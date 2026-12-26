import { BRAZIER_RADIUS, HEARTH_HP, HEARTH_RADIUS, OBELISK_RADIUS } from "../balance.js";

/** Hearth and solid objective prop config (C6 §1/§5, generators §3.3). */
export const HEARTH_CONFIG = Object.freeze({
  hp: HEARTH_HP,
  radius: HEARTH_RADIUS,
  obeliskRadius: OBELISK_RADIUS,
  brazierRadius: BRAZIER_RADIUS,
  /** Defend timers by depth 1-4 in seconds. */
  defendDurationSecondsByDepth: Object.freeze([45, 50, 55, 60] as const),
  /** Defend timers by depth 1-4 in ticks (20 Hz). */
  defendDurationTicksByDepth: Object.freeze([900, 1000, 1100, 1200] as const),
});
