export const PACKAGE_NAME = "@grouperer/protocol" as const;

export const MAX_PLAYERS = 4;
export const SLOT_COUNT = 4;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" as const;
export const ROOM_CODE_LENGTH = 6;

export const COLORS = ["teal", "coral", "gold", "violet"] as const;
export const SYMBOLS = ["circle", "triangle", "diamond", "square"] as const;

export const DISPLAY_NAME_MAX_LENGTH = 20;

export const GLYPH_IDS = ["moon", "leaf", "eye", "key", "star", "spoon"] as const;

/** Wire and server-loop limits shared by protocol, server and tests. */
export const INPUT_LIMITS = {
  maxQueue: 4,
  maxSeqLead: 8,
  maxRewindTicks: 5,
  historyTicks: 8,
  maxEventBatch: 128,
  maxEnemyProjectiles: 64,
  maxFrameBytes: 6144,
} as const;

/** Gameplay event codes carried in reliable `game:events` batches (C6 section 6). */
export const EVENT_CODES = [
  "spawn_telegraph",
  "spawn",
  "beam",
  "hit",
  "kill",
  "orb_spawn",
  "orb_hit_player",
  "orb_blocked",
  "orb_hit_world",
  "orb_hit_hearth",
  "dash",
  "shove",
  "launch",
  "pinball_hit",
  "bonk",
  "wall_bonk",
  "slam_telegraph",
  "slam_impact",
  "charge_telegraph",
  "charge_impact",
  "charge_stun",
  "roller_ring",
  "boss_stomp_telegraph",
  "boss_stomp_impact",
  "boss_volley",
  "boss_shockwave_telegraph",
  "boss_shockwave_tick",
  "boss_summon",
  "boss_phase",
  "boss_death",
  "rune_pad_complete",
  "rune_error",
  "rune_solved",
  "ember_pickup",
  "ember_drop",
  "ember_roll",
  "ember_deposit",
  "ember_wrong_socket",
  "revive_complete",
  "downed",
  "out",
  "room_clear",
  "room_failed",
  "hearth_damage",
  "wave_start",
  "boon_acquired",
] as const;

export type Color = (typeof COLORS)[number];
export type SymbolName = (typeof SYMBOLS)[number];
export type GlyphId = (typeof GLYPH_IDS)[number];
export type GameEventCode = (typeof EVENT_CODES)[number];
