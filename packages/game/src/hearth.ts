import { HEARTH_HP, HEARTH_RADIUS } from "./balance.js";

export interface HearthState {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly hp: number;
  readonly maxHp: number;
}

export function createHearth(x: number, z: number): HearthState {
  return { x, z, radius: HEARTH_RADIUS, hp: HEARTH_HP, maxHp: HEARTH_HP };
}

/** Apply damage to the Hearth, returning the updated state and the HP actually removed. */
export function damageHearth(
  hearth: HearthState,
  rawDamage: number,
): { hearth: HearthState; applied: number } {
  if (!Number.isFinite(rawDamage) || rawDamage <= 0 || hearth.hp <= 0) {
    return { hearth, applied: 0 };
  }
  const applied = Math.min(hearth.hp, Math.floor(rawDamage + 0.5));
  if (applied <= 0) return { hearth, applied: 0 };
  return { hearth: { ...hearth, hp: hearth.hp - applied }, applied };
}
