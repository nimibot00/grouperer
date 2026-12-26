import type { StaticGeometry } from "@grouperer/sim";
import { BRACE_MASS_MULT, BRACE_STILL_TICKS, resolveStatic } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import {
  COLLISION_PASSES,
  COLLISION_RESTITUTION,
  KNOCKBACK_CAP,
  KNOCKBACK_DECAY,
  KNOCKBACK_ZERO_EPSILON,
} from "../balance.js";

type MutableActor = { -readonly [K in keyof CombatActor]: CombatActor[K] };

export function isBraced(actor: Readonly<CombatActor>): boolean {
  return (
    actor.faction === "player" && actor.status === "up" && actor.braceTicks >= BRACE_STILL_TICKS
  );
}

/** Effective collision mass: braced players double their base mass (Big Boots already in baseMass). */
export function effectiveMass(actor: Readonly<CombatActor>): number {
  return actor.baseMass * (isBraced(actor) ? BRACE_MASS_MULT : 1);
}

/** Clamp a knockback vector to the C1 cap without changing direction. */
export function clampKnockback(kbX: number, kbZ: number): { x: number; z: number } {
  const speed = Math.hypot(kbX, kbZ);
  if (!Number.isFinite(speed) || speed <= KNOCKBACK_CAP) {
    if (!Number.isFinite(kbX) || !Number.isFinite(kbZ)) return { x: 0, z: 0 };
    return { x: kbX, z: kbZ };
  }
  const scale = KNOCKBACK_CAP / speed;
  return { x: kbX * scale, z: kbZ * scale };
}

/** Apply the per-tick knockback decay (x0.85, zero below 0.05, cap 20). */
export function decayKnockback(actor: Readonly<CombatActor>): CombatActor {
  if (actor.kbX === 0 && actor.kbZ === 0) return actor;
  let x = actor.kbX * KNOCKBACK_DECAY;
  let z = actor.kbZ * KNOCKBACK_DECAY;
  if (Math.hypot(x, z) < KNOCKBACK_ZERO_EPSILON) {
    x = 0;
    z = 0;
  } else {
    const clamped = clampKnockback(x, z);
    x = clamped.x;
    z = clamped.z;
  }
  return { ...actor, kbX: x, kbZ: z };
}

/**
 * Deterministic 3-pass mass-weighted solid-body collision solver (C1 section 3).
 * Inputs are not mutated; returns actors sorted by id with static collision resolved.
 * Knockback impulses only adjust kb velocities; base input/AI velocities are untouched.
 */
export function resolveActorCollisions(
  actors: readonly CombatActor[],
  geometry: StaticGeometry,
): CombatActor[] {
  const result: MutableActor[] = [...actors]
    .sort((a, b) => a.id - b.id)
    .map((actor) => ({ ...actor }));
  const clampStatic = (actor: MutableActor): void => {
    const fix = resolveStatic(actor.x, actor.z, actor.radius, geometry);
    actor.x = fix.x;
    actor.z = fix.z;
  };

  for (let pass = 0; pass < COLLISION_PASSES; pass += 1) {
    for (let i = 0; i < result.length; i += 1) {
      const a = result[i];
      if (a === undefined || !a.solid) continue;
      for (let j = i + 1; j < result.length; j += 1) {
        const b = result[j];
        if (b === undefined || !b.solid) continue;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        const minDist = a.radius + b.radius;
        let dist = Math.hypot(dx, dz);
        if (dist >= minDist) continue;
        if (dist <= 1e-9) {
          dx = 1;
          dz = 0;
          dist = 0;
        } else {
          dx /= dist;
          dz /= dist;
        }
        // Normal points from A to B. n = (dx, dz).
        const overlap = minDist - dist;
        const wA = 1 / Math.max(effectiveMass(a), 1e-6);
        const wB = 1 / Math.max(effectiveMass(b), 1e-6);
        const invSum = wA + wB;
        const shareA = wA / invSum;
        const shareB = wB / invSum;

        a.x -= dx * overlap * shareA;
        a.z -= dz * overlap * shareA;
        b.x += dx * overlap * shareB;
        b.z += dz * overlap * shareB;
        clampStatic(a);
        clampStatic(b);

        // Impulse exchange using knockback velocities only.
        const vn = (b.kbX - a.kbX) * dx + (b.kbZ - a.kbZ) * dz;
        if (vn < 0) {
          const impulse = (-(1 + COLLISION_RESTITUTION) * vn) / invSum;
          const clampedA = clampKnockback(a.kbX - dx * impulse * wA, a.kbZ - dz * impulse * wA);
          const clampedB = clampKnockback(b.kbX + dx * impulse * wB, b.kbZ + dz * impulse * wB);
          a.kbX = clampedA.x;
          a.kbZ = clampedA.z;
          b.kbX = clampedB.x;
          b.kbZ = clampedB.z;
        }
      }
    }
    for (const actor of result) {
      if (actor.solid) clampStatic(actor);
    }
  }

  return result;
}
