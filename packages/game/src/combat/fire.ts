import { DT } from "@grouperer/sim";

/** Tolerance that snaps floating-point cooldown residue to zero (e.g. 0.30 s = 6 ticks exactly). */
export const FIRE_COOLDOWN_EPSILON = 1e-9;
export const HOT_HANDS_BASE_INTERVAL = 0.3;
export const HOT_HANDS_STEP = 0.12;

/** Fire interval for a Hot Hands tier (C4): 0.30 / (1 + 0.12 x t) seconds. */
export function fireIntervalForHotHands(tier: number): number {
  const safeTier = Math.max(0, tier);
  return HOT_HANDS_BASE_INTERVAL / (1 + HOT_HANDS_STEP * safeTier);
}

export interface FireCooldownInput {
  readonly cooldown: number;
  /** True when the player is standing, not dashing, not carrying an ember, room active. */
  readonly canFire: boolean;
  readonly fire: boolean;
  readonly interval: number;
}

export interface FireCooldownResult {
  readonly cooldown: number;
  readonly fires: boolean;
}

/**
 * Exact C2 section 4 firing cadence:
 * 1. If cooldown > 0, subtract DT clamped to -DT (carrying a small negative remainder).
 * 2. If cooldown <= 0: fire when allowed and `fire` held (adding interval to the remainder);
 *    otherwise reset cooldown to 0 so shots are never banked.
 * Tiny floating-point residue is snapped to zero so 0.30 s fires exactly every 6 ticks.
 */
export function stepFireCooldown(input: FireCooldownInput): FireCooldownResult {
  let cooldown = input.cooldown;
  if (cooldown > 0) {
    cooldown = Math.max(-DT, cooldown - DT);
    if (Math.abs(cooldown) < FIRE_COOLDOWN_EPSILON) cooldown = 0;
  }
  if (cooldown <= 0) {
    if (input.canFire && input.fire) {
      return { cooldown: cooldown + input.interval, fires: true };
    }
    return { cooldown: 0, fires: false };
  }
  return { cooldown, fires: false };
}
