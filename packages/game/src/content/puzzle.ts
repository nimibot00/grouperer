import {
  EMBER_DEPOSIT_RADIUS,
  EMBER_PICKUP_LOCK_TICKS,
  EMBER_PICKUP_RADIUS,
  EMBER_ROLL_DISTANCE,
  EMBER_ROLL_SPEED,
  EMBER_ROLL_TICKS,
  REVIVE_ANCHOR_RADIUS,
  REVIVE_RADIUS,
  REVIVE_RECHANNEL_LOCK_TICKS,
  RUNE_PAD_OCCUPANCY_TICKS,
  RUNE_PAD_RADIUS,
} from "../balance.js";

export const RUNE_COUNTS_BY_PLAYERS = Object.freeze({
  smallPads: 4, // playerCount 1-2
  largePads: 5, // playerCount 3-4
  smallSequence: 3,
  largeSequence: 4,
  thresholdPlayers: 3,
});

export function runePadCount(playerCount: number): number {
  return playerCount >= RUNE_COUNTS_BY_PLAYERS.thresholdPlayers
    ? RUNE_COUNTS_BY_PLAYERS.largePads
    : RUNE_COUNTS_BY_PLAYERS.smallPads;
}

export function runeSequenceLength(playerCount: number): number {
  return playerCount >= RUNE_COUNTS_BY_PLAYERS.thresholdPlayers
    ? RUNE_COUNTS_BY_PLAYERS.largeSequence
    : RUNE_COUNTS_BY_PLAYERS.smallSequence;
}

export const EMBER_COUNTS_BY_PLAYERS = Object.freeze({
  small: 2, // playerCount 1-2
  large: 3, // playerCount 3-4
  thresholdPlayers: 3,
});

export function emberCountFor(playerCount: number): number {
  return playerCount >= EMBER_COUNTS_BY_PLAYERS.thresholdPlayers
    ? EMBER_COUNTS_BY_PLAYERS.large
    : EMBER_COUNTS_BY_PLAYERS.small;
}

/** Rune Relay timings/radii (C6 §5, generators §3.4). */
export const RUNE_RELAY_CONFIG = Object.freeze({
  padRadius: RUNE_PAD_RADIUS,
  occupancyTicks: RUNE_PAD_OCCUPANCY_TICKS,
});

/** Ember Delivery radii/timings (C2 §5, C6 §5). */
export const EMBER_DELIVERY_CONFIG = Object.freeze({
  pickupRadius: EMBER_PICKUP_RADIUS,
  depositRadius: EMBER_DEPOSIT_RADIUS,
  rollDistance: EMBER_ROLL_DISTANCE,
  rollTicks: EMBER_ROLL_TICKS,
  rollSpeed: EMBER_ROLL_SPEED,
  pickupLockTicks: EMBER_PICKUP_LOCK_TICKS,
});

/** Shared interact/revive rules (C2 §5). */
export const INTERACT_CONFIG = Object.freeze({
  reviveRadius: REVIVE_RADIUS,
  reviveAnchorRadius: REVIVE_ANCHOR_RADIUS,
  reviveRechannelLockTicks: REVIVE_RECHANNEL_LOCK_TICKS,
});

/** Placement clearances from generators §3.4 (used by puzzle generators/validators). */
export const RUNE_PLACEMENT = Object.freeze({
  margin: 1.5,
  spawnClearance: 2.5,
  portalClearance: 2.0,
  staticEdgeClearance: 1.5,
  padSpacing: 4.0,
});

export const EMBER_PLACEMENT = Object.freeze({
  margin: 1.5,
  brazierClearance: 6.0,
  socketSpacing: 3.5,
  staticEdgeClearance: 2.0,
  spawnClearance: 2.0,
  portalClearance: 2.0,
});

/** Puzzle harassment schedule (generators §4.5). */
export const PUZZLE_HARASS_CONFIG = Object.freeze({
  firstTelegraphTick: 60, // 3 s
  batchIntervalTicks: 100, // 5 s
  maxBatchSize: 2,
  maxActive: 6,
  bulwarkPackCap: 1,
});
