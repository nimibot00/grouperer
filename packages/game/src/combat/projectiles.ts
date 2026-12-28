import type { StaticGeometry } from "@grouperer/sim";
import { DT } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import { MAX_ENEMY_PROJECTILES } from "../balance.js";
import type { GameEvent } from "../events.js";
import type { HearthState } from "../hearth.js";
import { damageHearth } from "../hearth.js";
import { applyOrbContact } from "./damage.js";

export type ProjectileKind = "spitter" | "roller" | "boss";

export interface EnemyProjectile {
  readonly id: number;
  readonly ownerId: number;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly radius: number;
  readonly damage: number;
  readonly ttlTicks: number;
}

export interface AddProjectileResult {
  readonly projectiles: EnemyProjectile[];
  readonly added: EnemyProjectile | null;
}

/** Append a projectile while enforcing the 64-enemy-projectile cap. */
export function addEnemyProjectile(
  projectiles: readonly EnemyProjectile[],
  projectile: EnemyProjectile,
): AddProjectileResult {
  if (projectiles.length >= MAX_ENEMY_PROJECTILES) {
    return { projectiles: [...projectiles], added: null };
  }
  return { projectiles: [...projectiles, projectile], added: projectile };
}

export interface ProjectileStepParams {
  readonly projectiles: readonly EnemyProjectile[];
  readonly actors: readonly CombatActor[];
  readonly geometry: StaticGeometry;
  readonly hearth: HearthState | null;
  /** Team Doorstop tier (0-2) applied to orb damage to braced players. */
  readonly doorstopTier?: number;
}

export interface ProjectileStepResult {
  readonly projectiles: EnemyProjectile[];
  readonly actors: CombatActor[];
  readonly hearth: HearthState | null;
  readonly events: GameEvent[];
}

const T_EPSILON = 1e-9;

function segmentCircleT(
  px: number,
  pz: number,
  dx: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
): number | null {
  const fx = px - cx;
  const fz = pz - cz;
  const c = fx * fx + fz * fz - radius * radius;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a <= 1e-18) return null;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0 || t > 1) return null;
  return t;
}

/** Earliest static (circle or inset bounds) hit along the orb's segment, or null. */
function staticSweepT(
  px: number,
  pz: number,
  dx: number,
  dz: number,
  radius: number,
  geometry: StaticGeometry,
  ignoreCircleCenter?: { readonly x: number; readonly z: number },
): number | null {
  let best: number | null = null;
  const { halfW, halfD } = geometry.bounds;
  const minX = -halfW + radius;
  const maxX = halfW - radius;
  const minZ = -halfD + radius;
  const maxZ = halfD - radius;
  if (px < minX || px > maxX || pz < minZ || pz > maxZ) {
    best = 0;
  } else {
    let exitT = Number.POSITIVE_INFINITY;
    if (dx > 1e-12) exitT = Math.min(exitT, (maxX - px) / dx);
    else if (dx < -1e-12) exitT = Math.min(exitT, (minX - px) / dx);
    if (dz > 1e-12) exitT = Math.min(exitT, (maxZ - pz) / dz);
    else if (dz < -1e-12) exitT = Math.min(exitT, (minZ - pz) / dz);
    if (exitT >= 0 && exitT <= 1) best = exitT;
  }
  for (const circle of geometry.circles) {
    if (
      ignoreCircleCenter !== undefined &&
      Math.abs(circle.x - ignoreCircleCenter.x) <= 1e-9 &&
      Math.abs(circle.z - ignoreCircleCenter.z) <= 1e-9
    ) {
      continue;
    }
    const t = segmentCircleT(px, pz, dx, dz, circle.x, circle.z, circle.r + radius);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

/**
 * Advance enemy projectiles by one tick: move with swept collision against static geometry,
 * standing players (first standing player touched consumes the orb), and the Hearth.
 * Downed/out players and enemies are ignored. Orbs expire after `ttlTicks` ticks.
 */
export function stepEnemyProjectiles(params: ProjectileStepParams): ProjectileStepResult {
  const map = new Map<number, CombatActor>();
  for (const actor of [...params.actors].sort((a, b) => a.id - b.id)) map.set(actor.id, actor);
  let hearth = params.hearth;
  const events: GameEvent[] = [];
  const remaining: EnemyProjectile[] = [];

  const sortedProjectiles = [...params.projectiles].sort((a, b) => a.id - b.id);
  for (const orb of sortedProjectiles) {
    const dx = orb.vx * DT;
    const dz = orb.vz * DT;
    const nextX = orb.x + dx;
    const nextZ = orb.z + dz;

    // The Hearth is modeled as a solid static circle too; let the hearth target handle it
    // so reaching the Hearth emits orb_hit_hearth instead of orb_hit_world.
    const staticT = staticSweepT(
      orb.x,
      orb.z,
      dx,
      dz,
      orb.radius,
      params.geometry,
      hearth !== null ? { x: hearth.x, z: hearth.z } : undefined,
    );
    let bestT = staticT ?? Number.POSITIVE_INFINITY;
    let hit: { type: "static" | "player" | "hearth"; playerId?: number } | null =
      staticT !== null ? { type: "static" } : null;

    // Standing players in ascending id order; ties keep the lowest id.
    for (const actor of map.values()) {
      if (actor.faction !== "player" || actor.status !== "up" || !actor.solid) continue;
      const t = segmentCircleT(orb.x, orb.z, dx, dz, actor.x, actor.z, actor.radius + orb.radius);
      if (t === null) continue;
      if (t < bestT - T_EPSILON) {
        bestT = t;
        hit = { type: "player", playerId: actor.id };
      }
    }

    if (hearth !== null && hearth.hp > 0) {
      const t = segmentCircleT(
        orb.x,
        orb.z,
        dx,
        dz,
        hearth.x,
        hearth.z,
        hearth.radius + orb.radius,
      );
      if (t !== null && t < bestT - T_EPSILON) {
        bestT = t;
        hit = { type: "hearth" };
      }
    }

    if (hit !== null) {
      const hitX = orb.x + dx * Math.min(1, Math.max(0, bestT));
      const hitZ = orb.z + dz * Math.min(1, Math.max(0, bestT));
      if (hit.type === "static") {
        events.push({
          type: "orb_hit_world",
          projectileId: orb.id,
          ownerId: orb.ownerId,
          x: hitX,
          z: hitZ,
        });
      } else if (hit.type === "hearth" && hearth !== null) {
        const damaged = damageHearth(hearth, orb.damage);
        hearth = damaged.hearth;
        events.push({
          type: "orb_hit_hearth",
          projectileId: orb.id,
          ownerId: orb.ownerId,
          damage: damaged.applied,
          x: hitX,
          z: hitZ,
        });
      } else if (hit.type === "player" && hit.playerId !== undefined) {
        const target = map.get(hit.playerId);
        if (target !== undefined) {
          const result = applyOrbContact(target, orb.damage, params.doorstopTier ?? 0);
          if (result.consumed) {
            map.set(target.id, result.target);
            if (result.outcome?.blockedByInvulnerability) {
              events.push({
                type: "orb_blocked",
                projectileId: orb.id,
                ownerId: orb.ownerId,
                targetId: target.id,
                x: hitX,
                z: hitZ,
              });
            } else {
              events.push({
                type: "orb_hit_player",
                projectileId: orb.id,
                ownerId: orb.ownerId,
                targetId: target.id,
                damage: result.outcome?.applied ?? 0,
                x: hitX,
                z: hitZ,
                ...((result.outcome?.doorstopBlocked ?? 0) > 0
                  ? { doorstopBlocked: result.outcome?.doorstopBlocked ?? 0 }
                  : {}),
              });
            }
          }
        }
      }
      continue; // orb is consumed by world/player/hearth
    }

    const ttl = orb.ttlTicks - 1;
    if (ttl <= 0) continue; // expired silently
    remaining.push({ ...orb, x: nextX, z: nextZ, ttlTicks: ttl });
  }

  return {
    projectiles: remaining,
    actors: [...map.values()].sort((a, b) => a.id - b.id),
    hearth,
    events,
  };
}
