/**
 * Authoritative gameplay constants (C1, C2, C6). Starting balance values live here
 * and are extended by the content registry (F-018).
 */
import type { ActorKind } from "./actors.js";

export const PLAYER_HIT_IFRAMES_TICKS = 7; // 0.35 s at 20 Hz
export const REVIVE_IFRAMES_TICKS = 30; // 1.5 s
export const SPAWN_IFRAMES_TICKS = 20; // 1.0 s

export const COLLISION_PASSES = 3;
export const COLLISION_RESTITUTION = 0.15;
export const KNOCKBACK_CAP = 20;
export const KNOCKBACK_DECAY = 0.85;
export const KNOCKBACK_ZERO_EPSILON = 0.05;
export const DOORSTOP_MIN_BRACE_TICKS = 8;
export const DOORSTOP_REDUCTION_PER_TIER = 0.2;

export const SHOVE_BASE_DAMAGE = 10;
export const SHOVE_BASE_SPEED = 11;
export const SHOVE_MASS_DIVISOR = 4;
export const SHOVE_LAUNCH_THRESHOLD = 5;
export const HEAVY_SHOVE_DAMAGE = 6;
export const LAUNCH_MAX_TICKS = 24;
export const LAUNCH_MIN_SPEED = 1;
export const LAUNCH_MAX_HITS = 2;
export const LAUNCH_HIT_DAMAGE = 8;
export const LAUNCH_SELF_DAMAGE = 3;
export const LAUNCH_PLAYER_KNOCKBACK_SPEED = 4;
export const MAX_LAUNCHED_ENEMIES = 12;
export const ALLY_BEAM_DAMAGE_PCT = 0.5;

export const BASE_BEAM_DAMAGE = 14;
export const BASE_BEAM_RANGE = 11;
export const BASE_BEAM_WIDTH = 0.35;
export const BASE_BEAM_HALF_WIDTH = 0.175;
export const TWIN_WICK_STEP_DEG = 5;
export const NANNY_T1_MAX_PERP = 4;
export const NANNY_T1_MAX_BEND_DEG = 35;

export const MAX_ACTIVE_ENEMIES = 40;
export const MAX_ENEMY_PROJECTILES = 64;
export const MAX_EVENTS_PER_TICK = 128;
export const MAX_PUZZLE_HARASSMENT_ENEMIES = 6;
export const MAX_PLAYERS = 4;
export const HEARTH_HP = 180;
export const HEARTH_RADIUS = 1.1;
export const OBELISK_RADIUS = 0.9;
export const BRAZIER_RADIUS = 0.9;

// Player/lifecycle base values (C2, C3, C4, C6).
export const BASE_PLAYER_HP = 100;
export const BASE_PLAYER_MOVE_SPEED = 5.2;
export const BASE_FIRE_INTERVAL = 0.3;
export const BASE_REVIVE_TIME_SEC = 2.5;
export const BASE_REVIVE_TIME_TICKS = 50;
export const BASE_ROOM_CLEAR_HEAL_PCT = 0.15;
export const BLEEDOUT_TICKS = 500;
export const REVIVE_RADIUS = 2.2;
export const REVIVE_ANCHOR_RADIUS = 0.4;
export const REVIVE_RECHANNEL_LOCK_TICKS = 6;
export const EMBER_PICKUP_RADIUS = 1.4;
export const EMBER_DEPOSIT_RADIUS = 1.6;
export const EMBER_ROLL_DISTANCE = 2.5;
export const EMBER_ROLL_TICKS = 7;
export const EMBER_ROLL_SPEED = EMBER_ROLL_DISTANCE / (EMBER_ROLL_TICKS * 0.05);
export const EMBER_PICKUP_LOCK_TICKS = 12;
export const EMBER_START_RIM_RADIUS = 0.55;
export const RUNE_PAD_RADIUS = 0.9;
export const RUNE_PAD_OCCUPANCY_TICKS = 12;
export const ROOM_INTRO_TICKS = 40;
export const ROOM_CLEARED_TICKS = 24;
export const ROOM_FAILED_TICKS = 24;
export const SPAWN_TELEGRAPH_TICKS = 24;
export const ATTACK_WAVE_BEAT_TICKS = 30;

export interface ActorStats {
  readonly radius: number;
  readonly baseMass: number;
  readonly maxHp: number;
}

/** Base stats for every actor kind (C6). Starting values; tuned via balance.ts. */
export const ACTOR_STATS: Readonly<Record<ActorKind, ActorStats>> = {
  player: { radius: 0.55, baseMass: 2, maxHp: 100 },
  gloomling: { radius: 0.55, baseMass: 1, maxHp: 30 },
  skitter: { radius: 0.42, baseMass: 0.6, maxHp: 18 },
  spitter: { radius: 0.6, baseMass: 1.2, maxHp: 26 },
  bulwark: { radius: 1, baseMass: 6, maxHp: 150 },
  big_bully: { radius: 1.7, baseMass: 14, maxHp: 520 },
  big_roller: { radius: 1.5, baseMass: 12, maxHp: 460 },
  long_night: { radius: 2.2, baseMass: 24, maxHp: 1600 },
};
