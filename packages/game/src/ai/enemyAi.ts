import type { StaticGeometry } from "@grouperer/sim";
import { DT } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import { MAX_ENEMY_PROJECTILES } from "../balance.js";
import { applyDamage } from "../combat/damage.js";
import type { EnemyProjectile, ProjectileKind } from "../combat/projectiles.js";
import type { MeleeEnemyConfig } from "../content/enemies.js";
import {
  BULWARK_CONFIG,
  GLOOMLING_CONFIG,
  SKITTER_CONFIG,
  SPITTER_CONFIG,
} from "../content/enemies.js";
import { fastBalance } from "../content/fastBalance.js";
import type { GameEvent } from "../events.js";
import type { HearthState } from "../hearth.js";
import { damageHearth } from "../hearth.js";
import { clampKnockback } from "../physics/collision.js";

export const HEARTH_TARGET_ID = -1;

export type EnemyTargetFocus = "players" | "hearth";
export type EnemyAiPhase = "approach" | "windup" | "recover";

export interface EnemyBrain {
  readonly id: number;
  /** Target selection per room script/pack focus. */
  readonly focus: EnemyTargetFocus;
  readonly phase: EnemyAiPhase;
  readonly windupTicks: number;
  readonly recoverTicks: number;
  /** Remaining cooldown ticks (Spitter 48 from fire, Bulwark 56 from slam start). */
  readonly attackCooldownTicks: number;
  readonly targetId: number | null;
  /** Locked aim direction (Spitter windup / fired orb). */
  readonly aimDirX: number;
  readonly aimDirZ: number;
  /** Fixed slam center captured at Bulwark windup start. */
  readonly anchorX: number;
  readonly anchorZ: number;
}

export interface CreateEnemyBrainOptions {
  readonly focus?: EnemyTargetFocus;
  readonly phase?: EnemyAiPhase;
  readonly windupTicks?: number;
  readonly recoverTicks?: number;
  readonly attackCooldownTicks?: number;
  readonly targetId?: number | null;
  readonly aimDirX?: number;
  readonly aimDirZ?: number;
  readonly anchorX?: number;
  readonly anchorZ?: number;
}

export function createEnemyBrain(id: number, options: CreateEnemyBrainOptions = {}): EnemyBrain {
  return {
    id,
    focus: options.focus ?? "players",
    phase: options.phase ?? "approach",
    windupTicks: options.windupTicks ?? 0,
    recoverTicks: options.recoverTicks ?? 0,
    attackCooldownTicks: options.attackCooldownTicks ?? 0,
    targetId: options.targetId ?? null,
    aimDirX: options.aimDirX ?? 0,
    aimDirZ: options.aimDirZ ?? -1,
    anchorX: options.anchorX ?? 0,
    anchorZ: options.anchorZ ?? 0,
  };
}

export interface EnemyAiContext {
  readonly actors: readonly CombatActor[];
  readonly brains: readonly EnemyBrain[];
  readonly geometry: StaticGeometry;
  readonly tick: number;
  readonly hearth: HearthState | null;
  /** Number of enemy projectiles currently active (for the 64 cap). */
  readonly activeProjectileCount: number;
  /** Next deterministic projectile id to allocate. */
  readonly nextProjectileId: number;
  /** Team Doorstop tier (0-2) applied to enemy melee/slam damage to braced players. */
  readonly doorstopTier?: number;
}

export interface EnemyAiResult {
  readonly actors: CombatActor[];
  readonly brains: EnemyBrain[];
  readonly hearth: HearthState | null;
  readonly events: GameEvent[];
  readonly projectileSpawns: EnemyProjectile[];
  readonly nextProjectileId: number;
}

interface TargetInfo {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

const GAP_EPSILON = 1e-9;
const RANGE_EPSILON = 1e-9;
const MELEE_BY_KIND: Partial<Record<CombatActor["kind"], MeleeEnemyConfig>> = {
  gloomling: GLOOMLING_CONFIG,
  skitter: SKITTER_CONFIG,
};

function hypot(dx: number, dz: number): number {
  return Math.hypot(dx, dz);
}

function normalize(dx: number, dz: number): { x: number; z: number } | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return null;
  const len = hypot(dx, dz);
  if (len <= 1e-9) return null;
  return { x: dx / len, z: dz / len };
}

function nearestStandingPlayer(
  actors: ReadonlyMap<number, CombatActor>,
  x: number,
  z: number,
): TargetInfo | null {
  let best: CombatActor | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const actor of actors.values()) {
    if (actor.faction !== "player" || actor.status !== "up" || !actor.solid) continue;
    const dist = hypot(actor.x - x, actor.z - z);
    if (dist < bestDist || (dist === bestDist && best !== null && actor.id < best.id)) {
      best = actor;
      bestDist = dist;
    }
  }
  if (best === null) return null;
  return { id: best.id, x: best.x, z: best.z, radius: best.radius };
}

function selectTarget(
  actor: Readonly<CombatActor>,
  brain: EnemyBrain,
  actors: ReadonlyMap<number, CombatActor>,
  hearth: HearthState | null,
): TargetInfo | null {
  if (brain.focus === "hearth" && hearth !== null && hearth.hp > 0) {
    return { id: HEARTH_TARGET_ID, x: hearth.x, z: hearth.z, radius: hearth.radius };
  }
  return nearestStandingPlayer(actors, actor.x, actor.z);
}

function lockedTarget(
  brain: EnemyBrain,
  actors: ReadonlyMap<number, CombatActor>,
  hearth: HearthState | null,
): TargetInfo | null {
  if (brain.targetId === null) return null;
  if (brain.targetId === HEARTH_TARGET_ID) {
    if (hearth === null || hearth.hp <= 0) return null;
    return { id: HEARTH_TARGET_ID, x: hearth.x, z: hearth.z, radius: hearth.radius };
  }
  const actor = actors.get(brain.targetId);
  if (actor?.faction !== "player" || actor.status !== "up" || !actor.solid) return null;
  return { id: actor.id, x: actor.x, z: actor.z, radius: actor.radius };
}

/** True when the center-to-center segment intersects any static circle. */
export function hasLineOfSight(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  geometry: StaticGeometry,
  ignoreCircleCenter?: { readonly x: number; readonly z: number },
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const a = dx * dx + dz * dz;
  if (a <= 1e-18) return true;
  for (const circle of geometry.circles) {
    // The Hearth is itself a solid static circle; target LOS ignores the target prop's own circle.
    if (
      ignoreCircleCenter !== undefined &&
      Math.abs(circle.x - ignoreCircleCenter.x) <= 1e-9 &&
      Math.abs(circle.z - ignoreCircleCenter.z) <= 1e-9
    ) {
      continue;
    }
    const fx = ax - circle.x;
    const fz = az - circle.z;
    const c = fx * fx + fz * fz - circle.r * circle.r;
    if (c <= 0) return false;
    const b = 2 * (fx * dx + fz * dz);
    const disc = b * b - 4 * a * c;
    if (disc < 0) continue;
    const sqrtDisc = Math.sqrt(disc);
    const tEnter = (-b - sqrtDisc) / (2 * a);
    const tExit = (-b + sqrtDisc) / (2 * a);
    if (tExit < 0 || tEnter > 1) continue;
    return false;
  }
  return true;
}

function faceToward(actor: CombatActor, tx: number, tz: number): CombatActor {
  const dir = normalize(tx - actor.x, tz - actor.z);
  if (dir === null) return actor;
  return { ...actor, facingX: dir.x, facingZ: dir.z };
}

function applyPlayerDamage(
  target: CombatActor,
  rawDamage: number,
  doorstopTier = 0,
): { target: CombatActor; applied: number; blocked: boolean; doorstopBlocked: number } {
  const fast = fastBalance();
  const scaled = fast === null ? rawDamage : Math.round(rawDamage * fast.enemyDamageMult);
  const result = applyDamage(target, { rawDamage: scaled, source: "enemy", doorstopTier });
  return {
    target: result.target,
    applied: result.outcome.applied,
    blocked: result.outcome.blockedByInvulnerability,
    doorstopBlocked: result.outcome.doorstopBlocked,
  };
}

/**
 * Pure deterministic enemy AI step for Gloomling, Skitter, Spitter, and Bulwark (C6 §2).
 * Advances positions along AI velocity, handles windup/strike/recover/cooldown timelines,
 * applies melee/slam damage and knockback, and emits spawn requests for Spitter orbs.
 * Launched enemies have their AI suspended; dead/downed/out enemies are inert.
 * Knockback movement and static/actor collision resolution are composed by the world tick.
 */
export function stepEnemyAi(context: EnemyAiContext): EnemyAiResult {
  const map = new Map<number, CombatActor>();
  for (const actor of [...context.actors].sort((a, b) => a.id - b.id)) map.set(actor.id, actor);
  const brainMap = new Map<number, EnemyBrain>();
  for (const brain of [...context.brains].sort((a, b) => a.id - b.id)) {
    brainMap.set(brain.id, brain);
  }
  let hearth = context.hearth;
  let activeProjectiles = context.activeProjectileCount;
  let nextProjectileId = context.nextProjectileId;
  const events: GameEvent[] = [];
  const projectileSpawns: EnemyProjectile[] = [];

  const spawnSpitterOrb = (
    actor: CombatActor,
    brain: EnemyBrain,
  ): { brain: EnemyBrain; spawned: boolean } => {
    const dir = normalize(brain.aimDirX, brain.aimDirZ) ??
      normalize(actor.facingX, actor.facingZ) ?? {
        x: 0,
        z: -1,
      };
    let spawned = false;
    if (activeProjectiles < MAX_ENEMY_PROJECTILES) {
      const id = nextProjectileId;
      nextProjectileId += 1;
      activeProjectiles += 1;
      const kind: ProjectileKind = "spitter";
      const vx = dir.x * SPITTER_CONFIG.orbSpeed;
      const vz = dir.z * SPITTER_CONFIG.orbSpeed;
      projectileSpawns.push({
        id,
        ownerId: actor.id,
        kind,
        x: actor.x,
        z: actor.z,
        vx,
        vz,
        radius: SPITTER_CONFIG.orbRadius,
        damage: SPITTER_CONFIG.orbDamage * (fastBalance()?.enemyDamageMult ?? 1),
        ttlTicks: SPITTER_CONFIG.orbTtlTicks,
      });
      events.push({
        type: "orb_spawn",
        projectileId: id,
        ownerId: actor.id,
        kind,
        x: actor.x,
        z: actor.z,
        vx,
        vz,
        ttlTicks: SPITTER_CONFIG.orbTtlTicks,
      });
      spawned = true;
    }
    return {
      brain: {
        ...brain,
        phase: "approach",
        windupTicks: 0,
        attackCooldownTicks: SPITTER_CONFIG.cooldownTicks,
      },
      spawned,
    };
  };

  const enemyActors = [...map.values()].filter((actor) => actor.faction === "enemy");
  for (const actor of enemyActors) {
    const initialBrain = brainMap.get(actor.id);
    if (initialBrain === undefined) continue;
    if (actor.status !== "up" || !actor.solid) continue;
    // Launched enemies suspend AI (timers and cooldowns pause) until launch ends.
    if (actor.launchedBy !== null || actor.launchTicksRemaining > 0) continue;

    let currentActor = actor;
    let brain = initialBrain;
    if (brain.attackCooldownTicks > 0) {
      brain = { ...brain, attackCooldownTicks: Math.max(0, brain.attackCooldownTicks - 1) };
    }

    if (brain.phase === "recover") {
      const remaining = brain.recoverTicks - 1;
      brain =
        remaining <= 0
          ? { ...brain, recoverTicks: 0, phase: "approach" }
          : { ...brain, recoverTicks: remaining };
      brainMap.set(actor.id, brain);
      map.set(actor.id, currentActor);
      continue;
    }

    if (brain.phase === "windup") {
      const remaining = brain.windupTicks - 1;
      if (remaining > 0) {
        brain = { ...brain, windupTicks: remaining };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }

      const kind = currentActor.kind;
      const melee = MELEE_BY_KIND[kind];
      if (melee !== undefined) {
        // Melee strike: revalidate the locked target and reach (+0.25 u slack).
        const target = lockedTarget(brain, map, hearth);
        if (target !== null) {
          const gap =
            hypot(target.x - currentActor.x, target.z - currentActor.z) -
            currentActor.radius -
            target.radius;
          if (gap <= melee.reach + melee.strikeReachSlack + GAP_EPSILON) {
            if (target.id === HEARTH_TARGET_ID) {
              if (hearth !== null) {
                const damaged = damageHearth(hearth, melee.damageHearth);
                hearth = damaged.hearth;
                events.push({
                  type: "hearth_damage",
                  amount: damaged.applied,
                  hp: hearth.hp,
                  x: hearth.x,
                  z: hearth.z,
                  source: melee.kind,
                });
              }
            } else {
              const player = map.get(target.id);
              if (player !== undefined) {
                const hit = applyPlayerDamage(player, melee.damagePlayer, context.doorstopTier);
                map.set(player.id, hit.target);
                if (hit.applied > 0) {
                  events.push({
                    type: "melee_hit",
                    enemyId: currentActor.id,
                    targetId: player.id,
                    damage: hit.applied,
                    x: player.x,
                    z: player.z,
                    ...(hit.doorstopBlocked > 0 ? { doorstopBlocked: hit.doorstopBlocked } : {}),
                  });
                }
              }
            }
          }
        }
        brain = {
          ...brain,
          phase: "recover",
          windupTicks: 0,
          recoverTicks: melee.recoverTicks,
        };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }

      if (kind === "spitter") {
        brain = spawnSpitterOrb(currentActor, { ...brain, windupTicks: 0 }).brain;
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }

      if (kind === "bulwark") {
        const anchorX = brain.anchorX;
        const anchorZ = brain.anchorZ;
        const playerIds: number[] = [];
        const doorstopBlockedByPlayer: Record<number, number> = {};
        for (const candidate of [...map.values()].sort((a, b) => a.id - b.id)) {
          if (candidate.faction !== "player" || candidate.status !== "up" || !candidate.solid) {
            continue;
          }
          if (
            hypot(candidate.x - anchorX, candidate.z - anchorZ) >
            BULWARK_CONFIG.slamRadius + GAP_EPSILON
          ) {
            continue;
          }
          const hit = applyPlayerDamage(
            candidate,
            BULWARK_CONFIG.slamDamagePlayer,
            context.doorstopTier,
          );
          if (hit.doorstopBlocked > 0) {
            doorstopBlockedByPlayer[candidate.id] = hit.doorstopBlocked;
          }
          let updated = hit.target;
          if (hit.applied > 0) {
            const away = normalize(candidate.x - anchorX, candidate.z - anchorZ) ?? { x: 1, z: 0 };
            const kb = clampKnockback(
              updated.kbX + away.x * BULWARK_CONFIG.slamKnockback,
              updated.kbZ + away.z * BULWARK_CONFIG.slamKnockback,
            );
            updated = { ...updated, kbX: kb.x, kbZ: kb.z };
            playerIds.push(candidate.id);
          }
          map.set(candidate.id, updated);
        }
        let hearthHit = false;
        if (
          hearth !== null &&
          hearth.hp > 0 &&
          hypot(hearth.x - anchorX, hearth.z - anchorZ) <=
            BULWARK_CONFIG.slamRadius + hearth.radius + GAP_EPSILON
        ) {
          const damaged = damageHearth(hearth, BULWARK_CONFIG.slamDamageHearth);
          hearth = damaged.hearth;
          hearthHit = true;
          events.push({
            type: "hearth_damage",
            amount: damaged.applied,
            hp: hearth.hp,
            x: hearth.x,
            z: hearth.z,
            source: "bulwark",
          });
        }
        events.push({
          type: "slam_impact",
          enemyId: currentActor.id,
          x: anchorX,
          z: anchorZ,
          radius: BULWARK_CONFIG.slamRadius,
          playerIds,
          hearthHit,
          ...(Object.keys(doorstopBlockedByPlayer).length > 0 ? { doorstopBlockedByPlayer } : {}),
        });
        brain = {
          ...brain,
          phase: "recover",
          windupTicks: 0,
          recoverTicks: BULWARK_CONFIG.slamRecoverTicks,
        };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }

      // Unknown enemy kind with an active windup: return to approach safely.
      brain = { ...brain, phase: "approach", windupTicks: 0 };
      brainMap.set(actor.id, brain);
      map.set(actor.id, currentActor);
      continue;
    }

    // Approach phase.
    const kind = currentActor.kind;
    if (kind === "spitter") {
      const target = selectTarget(currentActor, brain, map, hearth);
      if (target === null) {
        brain = { ...brain, targetId: null };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }
      currentActor = faceToward(currentActor, target.x, target.z);
      const dx = target.x - currentActor.x;
      const dz = target.z - currentActor.z;
      const dist = hypot(dx, dz);
      const dir = normalize(dx, dz);
      const canAttack =
        dist >= SPITTER_CONFIG.attackMinRange - RANGE_EPSILON &&
        dist <= SPITTER_CONFIG.attackMaxRange + RANGE_EPSILON &&
        hasLineOfSight(
          currentActor.x,
          currentActor.z,
          target.x,
          target.z,
          context.geometry,
          target.id === HEARTH_TARGET_ID ? { x: target.x, z: target.z } : undefined,
        ) &&
        brain.attackCooldownTicks <= SPITTER_CONFIG.windupTicks;
      if (canAttack) {
        const aim = normalize(dx, dz) ?? { x: currentActor.facingX, z: currentActor.facingZ };
        brain = {
          ...brain,
          phase: "windup",
          windupTicks: SPITTER_CONFIG.windupTicks,
          targetId: target.id,
          aimDirX: aim.x,
          aimDirZ: aim.z,
        };
        currentActor = { ...currentActor, facingX: aim.x, facingZ: aim.z };
      } else if (dir !== null) {
        const step = SPITTER_CONFIG.speed * DT * (fastBalance()?.enemySpeedMult ?? 1);
        if (dist < SPITTER_CONFIG.minRange - RANGE_EPSILON) {
          currentActor = {
            ...currentActor,
            x: currentActor.x - dir.x * step,
            z: currentActor.z - dir.z * step,
          };
        } else if (dist > SPITTER_CONFIG.maxRange + RANGE_EPSILON) {
          currentActor = {
            ...currentActor,
            x: currentActor.x + dir.x * step,
            z: currentActor.z + dir.z * step,
          };
        }
        brain = { ...brain, targetId: target.id };
      } else {
        brain = { ...brain, targetId: target.id };
      }
      brainMap.set(actor.id, brain);
      map.set(actor.id, currentActor);
      continue;
    }

    if (kind === "bulwark") {
      const target = selectTarget(currentActor, brain, map, hearth);
      if (target === null) {
        brain = { ...brain, targetId: null };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }
      currentActor = faceToward(currentActor, target.x, target.z);
      const dx = target.x - currentActor.x;
      const dz = target.z - currentActor.z;
      const dist = hypot(dx, dz);
      const gap = dist - currentActor.radius - target.radius;
      const inSlamReach =
        target.id === HEARTH_TARGET_ID
          ? gap <= GAP_EPSILON
          : gap <= BULWARK_CONFIG.slamPlayerGap + GAP_EPSILON;
      brain = { ...brain, targetId: target.id };
      if (inSlamReach && brain.attackCooldownTicks === 0) {
        brain = {
          ...brain,
          phase: "windup",
          windupTicks: BULWARK_CONFIG.slamWindupTicks,
          attackCooldownTicks: BULWARK_CONFIG.slamCooldownTicks,
          anchorX: currentActor.x,
          anchorZ: currentActor.z,
        };
        events.push({
          type: "slam_telegraph",
          enemyId: currentActor.id,
          x: currentActor.x,
          z: currentActor.z,
          radius: BULWARK_CONFIG.slamRadius,
          endTick: context.tick + BULWARK_CONFIG.slamWindupTicks,
        });
      } else if (!inSlamReach) {
        const dir = normalize(dx, dz);
        if (dir !== null) {
          const step = BULWARK_CONFIG.speed * DT * (fastBalance()?.enemySpeedMult ?? 1);
          currentActor = {
            ...currentActor,
            x: currentActor.x + dir.x * step,
            z: currentActor.z + dir.z * step,
          };
        }
      }
      brainMap.set(actor.id, brain);
      map.set(actor.id, currentActor);
      continue;
    }

    const melee = MELEE_BY_KIND[kind];
    if (melee !== undefined) {
      const target = selectTarget(currentActor, brain, map, hearth);
      if (target === null) {
        brain = { ...brain, targetId: null };
        brainMap.set(actor.id, brain);
        map.set(actor.id, currentActor);
        continue;
      }
      currentActor = faceToward(currentActor, target.x, target.z);
      const dx = target.x - currentActor.x;
      const dz = target.z - currentActor.z;
      const dist = hypot(dx, dz);
      const gap = dist - currentActor.radius - target.radius;
      if (gap <= melee.reach + GAP_EPSILON) {
        brain = {
          ...brain,
          phase: "windup",
          windupTicks: melee.windupTicks,
          targetId: target.id,
        };
      } else {
        const dir = normalize(dx, dz);
        if (dir !== null) {
          const step = melee.speed * DT * (fastBalance()?.enemySpeedMult ?? 1);
          currentActor = {
            ...currentActor,
            x: currentActor.x + dir.x * step,
            z: currentActor.z + dir.z * step,
          };
        }
        brain = { ...brain, targetId: target.id };
      }
      brainMap.set(actor.id, brain);
      map.set(actor.id, currentActor);
      continue;
    }

    // Other enemy kinds (elites/boss) are handled by their own modules (later milestones).
    map.set(actor.id, currentActor);
  }

  return {
    actors: [...map.values()].sort((a, b) => a.id - b.id),
    brains: [...brainMap.values()].sort((a, b) => a.id - b.id),
    hearth,
    events,
    projectileSpawns,
    nextProjectileId,
  };
}
