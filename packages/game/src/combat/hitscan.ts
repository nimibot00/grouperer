import type { StaticGeometry } from "@grouperer/sim";
import { raycastStatic } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import {
  BASE_BEAM_DAMAGE,
  BASE_BEAM_HALF_WIDTH,
  BASE_BEAM_RANGE,
  NANNY_T1_MAX_BEND_DEG,
  NANNY_T1_MAX_PERP,
  TWIN_WICK_STEP_DEG,
} from "../balance.js";
import type { BeamModifiers } from "../content/modifiers.js";
import type { GameEvent } from "../events.js";
import { roundHalfUp } from "../math.js";
import { applyDamage } from "./damage.js";
import type { EnemyHistory } from "./history.js";
import { findHistoryEntry, rewoundEnemyPosition } from "./history.js";

const DEG_TO_RAD = Math.PI / 180;
const AIM_EPSILON = 0.001;
const GEOMETRY_EPSILON = 1e-9;

export interface BeamVector {
  readonly x: number;
  readonly z: number;
}

export interface BeamEnemyHit {
  readonly enemyId: number;
  readonly x: number;
  readonly z: number;
  readonly distance: number;
}

export interface BeamAllyHit {
  readonly targetId: number;
  readonly x: number;
  readonly z: number;
  readonly distance: number;
}

export interface BeamResult {
  readonly beamIndex: number;
  readonly dirX: number;
  readonly dirZ: number;
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
  readonly blocked: boolean;
  readonly hits: readonly BeamEnemyHit[];
  readonly allyHits: readonly BeamAllyHit[];
}

export interface VolleyParams {
  readonly actors: readonly CombatActor[];
  readonly geometry: StaticGeometry;
  readonly tick: number;
  readonly shooterId: number;
  /** Raw input aim; zero keeps facing. */
  readonly aimX: number;
  readonly aimZ: number;
  readonly facingX: number;
  readonly facingZ: number;
  /** Client viewTick (unclamped; the resolver clamps to [tick - 5, tick]). */
  readonly viewTick: number;
  readonly history: EnemyHistory;
  readonly modifiers: BeamModifiers;
}

export interface VolleyResult {
  readonly actors: CombatActor[];
  readonly events: GameEvent[];
  readonly beams: BeamResult[];
}

export function beamDamageFor(modifiers: Pick<BeamModifiers, "damageMult">): number {
  return Math.max(1, roundHalfUp(BASE_BEAM_DAMAGE * modifiers.damageMult));
}

export function beamRangeFor(modifiers: Pick<BeamModifiers, "rangeMult">): number {
  return BASE_BEAM_RANGE * modifiers.rangeMult;
}

export function beamHalfWidthFor(modifiers: Pick<BeamModifiers, "widthMult">): number {
  return BASE_BEAM_HALF_WIDTH * modifiers.widthMult;
}

/** Normalize a vector; returns null for zero/non-finite input. */
export function normalizeVector(x: number, z: number): BeamVector | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const len = Math.hypot(x, z);
  if (len < AIM_EPSILON) return null;
  return { x: x / len, z: z / len };
}

/**
 * Twin Wick spread: `beamCount` directions evenly spaced from -5°(n-1) to +5°(n-1)
 * around the center aim (n=2: ±5°; n=3: -10°, 0°, +10°).
 */
export function spreadBeamDirections(
  centerX: number,
  centerZ: number,
  beamCount: number,
): BeamVector[] {
  const center = normalizeVector(centerX, centerZ) ?? { x: 0, z: -1 };
  const count = Math.max(1, Math.trunc(beamCount));
  const baseAngle = Math.atan2(center.z, center.x);
  if (count === 1) return [center];
  const maxOffsetDeg = TWIN_WICK_STEP_DEG * (count - 1);
  const dirs: BeamVector[] = [];
  for (let i = 0; i < count; i += 1) {
    const offsetDeg = -maxOffsetDeg + (2 * maxOffsetDeg * i) / (count - 1);
    const angle = baseAngle + offsetDeg * DEG_TO_RAD;
    dirs.push({ x: Math.cos(angle), z: Math.sin(angle) });
  }
  return dirs;
}

/** Raw center aim: input aim if non-zero, otherwise facing. */
export function resolveCenterAim(
  aimX: number,
  aimZ: number,
  facingX: number,
  facingZ: number,
): BeamVector {
  return normalizeVector(aimX, aimZ) ?? normalizeVector(facingX, facingZ) ?? { x: 0, z: -1 };
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

interface Candidate {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

function rayCircleT(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  cx: number,
  cz: number,
  radius: number,
): number | null {
  const ocX = originX - cx;
  const ocZ = originZ - cz;
  const b = ocX * dirX + ocZ * dirZ;
  const c = ocX * ocX + ocZ * ocZ - radius * radius;
  if (c <= 0) return 0; // origin already inside the expanded circle
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const tEnter = -b - sqrtDisc;
  const tExit = -b + sqrtDisc;
  if (tEnter >= 0) return tEnter;
  if (tExit >= 0) return 0;
  return null;
}

/**
 * Nanny Lantern center-aim adjustment (C4):
 * - tier 1: bend toward the nearest enemy (Euclidean, ties lowest id) within 4.0 u
 *   perpendicular distance of the aim ray and within beam range, capped at 35°.
 * - tier 2: aim directly at the nearest enemy within beam range (ties lowest id),
 *   regardless of input aim; no target keeps input aim.
 * Only considers live enemies at their rewound viewTick positions.
 */
export function applyNannyLantern(
  originX: number,
  originZ: number,
  centerAim: BeamVector,
  enemies: readonly Candidate[],
  range: number,
  nannyTier: number,
): BeamVector {
  if (nannyTier < 1) return centerAim;
  if (nannyTier >= 2) {
    let best: Candidate | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const enemy of enemies) {
      const dist = Math.hypot(enemy.x - originX, enemy.z - originZ);
      if (dist > range + GEOMETRY_EPSILON) continue;
      if (dist < bestDist || (dist === bestDist && best !== null && enemy.id < best.id)) {
        best = enemy;
        bestDist = dist;
      }
    }
    if (best === null) return centerAim;
    const dx = best.x - originX;
    const dz = best.z - originZ;
    return normalizeVector(dx, dz) ?? centerAim;
  }

  let best: Candidate | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const enemy of enemies) {
    const dx = enemy.x - originX;
    const dz = enemy.z - originZ;
    const dist = Math.hypot(dx, dz);
    if (dist > range + GEOMETRY_EPSILON) continue;
    const along = dx * centerAim.x + dz * centerAim.z;
    if (along < 0) continue;
    const perp = Math.abs(dx * centerAim.z - dz * centerAim.x);
    if (perp > NANNY_T1_MAX_PERP + GEOMETRY_EPSILON) continue;
    if (dist < bestDist || (dist === bestDist && best !== null && enemy.id < best.id)) {
      best = enemy;
      bestDist = dist;
    }
  }
  if (best === null) return centerAim;
  const targetAngle = Math.atan2(best.z - originZ, best.x - originX);
  const baseAngle = Math.atan2(centerAim.z, centerAim.x);
  const maxBend = NANNY_T1_MAX_BEND_DEG * DEG_TO_RAD;
  const delta = Math.max(-maxBend, Math.min(maxBend, normalizeAngle(targetAngle - baseAngle)));
  const angle = baseAngle + delta;
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

/**
 * Resolve one lantern volley: Nanny Lantern center aim, Twin Wick spread, then each beam
 * independently as a hitscan against rewound enemy positions and (with Sibling Rivalry)
 * current standing allies. Applies damage and emits beam/hit/kill events.
 */
export function resolveVolley(params: VolleyParams): VolleyResult {
  const sortedRaw = [...params.actors].sort((a, b) => a.id - b.id);
  const map = new Map<number, CombatActor>();
  for (const actor of sortedRaw) map.set(actor.id, actor);

  const shooter = map.get(params.shooterId);
  const unchanged = (): VolleyResult => ({ actors: sortedRaw, events: [], beams: [] });
  if (shooter?.faction !== "player" || shooter.status !== "up") return unchanged();

  const originX = shooter.x;
  const originZ = shooter.z;
  const modifiers = params.modifiers;
  const range = beamRangeFor(modifiers);
  const halfWidth = beamHalfWidthFor(modifiers);
  const damage = beamDamageFor(modifiers);
  const maxHits = 1 + Math.max(0, Math.trunc(modifiers.pierce));
  const viewEntry = findHistoryEntry(params.history, params.tick, params.viewTick);

  // Rewound positions for every enemy alive at the current tick.
  const rewinded = new Map<number, Candidate>();
  for (const actor of map.values()) {
    if (actor.faction !== "enemy" || actor.status !== "up") continue;
    const pos = rewoundEnemyPosition(actor, viewEntry);
    rewinded.set(actor.id, { id: actor.id, x: pos.x, z: pos.z, radius: pos.radius });
  }
  const enemyCandidates = [...rewinded.values()].sort((a, b) => a.id - b.id);

  const rawCenter = resolveCenterAim(params.aimX, params.aimZ, params.facingX, params.facingZ);
  const centerAim = applyNannyLantern(
    originX,
    originZ,
    rawCenter,
    enemyCandidates,
    range,
    modifiers.nannyTier,
  );
  const directions = spreadBeamDirections(centerAim.x, centerAim.z, modifiers.beamCount);

  const events: GameEvent[] = [];
  const beams: BeamResult[] = [];

  for (let beamIndex = 0; beamIndex < directions.length; beamIndex += 1) {
    const dir = directions[beamIndex];
    if (dir === undefined) continue;
    const staticHit = raycastStatic(originX, originZ, dir.x, dir.z, range, params.geometry);
    const blocked = staticHit.kind !== null;
    const tMax = Math.min(range, staticHit.distance);
    const toX = originX + dir.x * tMax;
    const toZ = originZ + dir.z * tMax;

    const candidateHits: BeamEnemyHit[] = [];
    for (const candidate of enemyCandidates) {
      const t = rayCircleT(
        originX,
        originZ,
        dir.x,
        dir.z,
        candidate.x,
        candidate.z,
        candidate.radius + halfWidth,
      );
      if (t === null || t < -GEOMETRY_EPSILON || t > tMax + GEOMETRY_EPSILON) continue;
      candidateHits.push({
        enemyId: candidate.id,
        x: candidate.x,
        z: candidate.z,
        distance: Math.max(0, t),
      });
    }
    candidateHits.sort((a, b) => a.distance - b.distance || a.enemyId - b.enemyId);

    const enemyHits: BeamEnemyHit[] = [];
    const damageEvents: GameEvent[] = [];
    for (const candidateHit of candidateHits) {
      if (enemyHits.length >= maxHits) break;
      const target = map.get(candidateHit.enemyId);
      if (target?.status !== "up" || !target.solid) continue;
      const result = applyDamage(target, { rawDamage: damage, source: "enemy" });
      map.set(result.target.id, result.target);
      if (result.outcome.applied <= 0) continue;
      enemyHits.push(candidateHit);
      damageEvents.push({
        type: "hit",
        shooterId: params.shooterId,
        targetId: candidateHit.enemyId,
        damage: result.outcome.applied,
        source: "beam",
        x: candidateHit.x,
        z: candidateHit.z,
      });
      if (result.target.status === "dead") {
        damageEvents.push({
          type: "kill",
          killerId: params.shooterId,
          enemyId: candidateHit.enemyId,
          x: candidateHit.x,
          z: candidateHit.z,
        });
      }
    }

    const allyHits: BeamAllyHit[] = [];
    const allyEvents: GameEvent[] = [];
    if (modifiers.friendlyFireEnabled) {
      const allies: BeamAllyHit[] = [];
      for (const actor of map.values()) {
        if (actor.faction !== "player" || actor.status !== "up" || !actor.solid) continue;
        if (actor.id === params.shooterId) continue;
        const t = rayCircleT(
          originX,
          originZ,
          dir.x,
          dir.z,
          actor.x,
          actor.z,
          actor.radius + halfWidth,
        );
        if (t === null || t < -GEOMETRY_EPSILON || t > tMax + GEOMETRY_EPSILON) continue;
        allies.push({ targetId: actor.id, x: actor.x, z: actor.z, distance: Math.max(0, t) });
      }
      allies.sort((a, b) => a.distance - b.distance || a.targetId - b.targetId);
      for (const allyHit of allies) {
        const target = map.get(allyHit.targetId);
        if (target?.status !== "up") continue;
        const result = applyDamage(target, {
          rawDamage: damage,
          source: "ally_beam",
          allyBeamDamagePct: modifiers.allyBeamDamagePct,
          doorstopTier: Math.max(
            0,
            Math.min(2, Math.round((1 - modifiers.bracedDamageTakenMult) / 0.2)),
          ),
        });
        map.set(result.target.id, result.target);
        if (result.outcome.applied <= 0) continue;
        allyHits.push(allyHit);
        allyEvents.push({
          type: "hit",
          shooterId: params.shooterId,
          targetId: allyHit.targetId,
          damage: result.outcome.applied,
          source: "ally_beam",
          x: allyHit.x,
          z: allyHit.z,
          ...(result.outcome.doorstopBlocked > 0
            ? { doorstopBlocked: result.outcome.doorstopBlocked }
            : {}),
        });
      }
    }

    events.push({
      type: "beam",
      shooterId: params.shooterId,
      beamIndex,
      fromX: originX,
      fromZ: originZ,
      toX,
      toZ,
      hits: enemyHits.map((h) => ({ enemyId: h.enemyId, x: h.x, z: h.z })),
      allyHits: allyHits.map((h) => ({ targetId: h.targetId, x: h.x, z: h.z })),
      blocked,
    });
    events.push(...damageEvents, ...allyEvents);
    beams.push({
      beamIndex,
      dirX: dir.x,
      dirZ: dir.z,
      fromX: originX,
      fromZ: originZ,
      toX,
      toZ,
      blocked,
      hits: enemyHits,
      allyHits,
    });
  }

  return { actors: [...map.values()].sort((a, b) => a.id - b.id), events, beams };
}
