/** Shared fixed-step and player movement constants (C1, C2, C6). */

export const TICK_HZ = 20 as const;
export const DT = 1 / TICK_HZ;

export const PLAYER_RADIUS = 0.55;
export const PLAYER_BASE_MASS = 2.0;
export const PLAYER_MOVE_SPEED = 5.2;

export const DASH_TICKS = 4;
export const DASH_SPEED = 14.4; // 4 ticks * 0.05 s * 14.4 = 2.88 u
export const DASH_IFRAME_TICKS = 5;
export const DASH_COOLDOWN_TICKS = 44;

export const EMBER_CARRY_SPEED_MULT = 0.85;
export const CRAWL_SPEED = 1.2;
export const CRAWL_SPEED_MULT = CRAWL_SPEED / PLAYER_MOVE_SPEED;

export const MAX_KNOCKBACK_SPEED = 20;
export const KNOCKBACK_DECAY_PER_TICK = 0.85;
export const KNOCKBACK_ZERO_EPSILON = 0.05;

export const BRACE_STILL_TICKS = 4;
export const BRACE_STILL_SPEED = 0.2;
export const BRACE_MOVE_EPSILON = 0.05;
export const BRACE_MASS_MULT = 2.0;

export const DASH_MOVE_EPSILON = 0.2;
export const EPSILON = 1e-9;

/** Total distance covered by one unblocked dash. */
export const DASH_DISTANCE = DASH_SPEED * DT * DASH_TICKS;
