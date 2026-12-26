import {
  ATTACK_WAVE_BEAT_TICKS,
  MAX_ACTIVE_ENEMIES,
  MAX_ENEMY_PROJECTILES,
  MAX_EVENTS_PER_TICK,
  MAX_LAUNCHED_ENEMIES,
  MAX_PLAYERS,
  MAX_PUZZLE_HARASSMENT_ENEMIES,
  ROOM_CLEARED_TICKS,
  ROOM_FAILED_TICKS,
  ROOM_INTRO_TICKS,
  SPAWN_TELEGRAPH_TICKS,
} from "../balance.js";
import { roundHalfUp } from "../math.js";
import type { EnemyKindForContent } from "./enemyKinds.js";

export const GLOBAL_CAPS = Object.freeze({
  maxPlayers: MAX_PLAYERS,
  maxActiveEnemies: MAX_ACTIVE_ENEMIES,
  maxEnemyProjectiles: MAX_ENEMY_PROJECTILES,
  maxLaunchedEnemies: MAX_LAUNCHED_ENEMIES,
  maxPuzzleHarassmentEnemies: MAX_PUZZLE_HARASSMENT_ENEMIES,
  maxEventsPerTick: MAX_EVENTS_PER_TICK,
});

/** Room sub-phase timings (C3, C6 §5). */
export const ROOM_TIMINGS = Object.freeze({
  introTicks: ROOM_INTRO_TICKS,
  clearedTicks: ROOM_CLEARED_TICKS,
  failedTicks: ROOM_FAILED_TICKS,
  spawnTelegraphTicks: SPAWN_TELEGRAPH_TICKS,
  attackWaveBeatTicks: ATTACK_WAVE_BEAT_TICKS,
  attackFirstBatchTick: 20,
  attackBatchIntervalTicks: 20,
  defendFirstTelegraphTick: 10,
  defendLastTelegraphBeforeEndTicks: 160, // 8 s
  puzzleFirstTelegraphTick: 60,
  puzzleBatchIntervalTicks: 100,
});

export interface DepthEncounterConfig {
  readonly depth: 1 | 2 | 3 | 4;
  readonly attackWaveBudget: number;
  readonly attackWaves: number;
  readonly defendTotalBudget: number;
  readonly puzzleBudget: number;
  readonly pool: readonly EnemyKindForContent[];
  readonly guarantees: readonly { readonly kind: EnemyKindForContent; readonly count: number }[];
}

/** Encounter depth table (generators §4.1). */
export const ENCOUNTER_DEPTHS: Readonly<Record<1 | 2 | 3 | 4, DepthEncounterConfig>> =
  Object.freeze({
    1: {
      depth: 1,
      attackWaveBudget: 10,
      attackWaves: 2,
      defendTotalBudget: 24,
      puzzleBudget: 6,
      pool: ["gloomling", "skitter"],
      guarantees: [],
    },
    2: {
      depth: 2,
      attackWaveBudget: 14,
      attackWaves: 2,
      defendTotalBudget: 32,
      puzzleBudget: 7,
      pool: ["gloomling", "skitter", "spitter"],
      guarantees: [{ kind: "spitter", count: 1 }],
    },
    3: {
      depth: 3,
      attackWaveBudget: 16,
      attackWaves: 3,
      defendTotalBudget: 40,
      puzzleBudget: 8,
      pool: ["gloomling", "skitter", "spitter", "bulwark"],
      guarantees: [
        { kind: "spitter", count: 1 },
        { kind: "bulwark", count: 1 },
      ],
    },
    4: {
      depth: 4,
      attackWaveBudget: 20,
      attackWaves: 3,
      defendTotalBudget: 48,
      puzzleBudget: 10,
      pool: ["gloomling", "skitter", "spitter", "bulwark"],
      guarantees: [
        { kind: "spitter", count: 1 },
        { kind: "bulwark", count: 1 },
      ],
    },
  });

export const ENCOUNTER_SCALING = Object.freeze({
  playerScalePerExtraPlayer: 0.35,
  guaranteedSpitterMinBudget: 6,
});

/** Scale an encounter budget: round(base × (1 + 0.35 × (players - 1))) half up. */
export function scaleEncounterBudget(base: number, playerCount: number): number {
  const players = Math.max(1, Math.min(MAX_PLAYERS, Math.floor(playerCount)));
  const scale = 1 + ENCOUNTER_SCALING.playerScalePerExtraPlayer * (players - 1);
  return roundHalfUp(base * scale);
}

export const ENEMY_THREAT_COST: Readonly<Record<EnemyKindForContent, number>> = Object.freeze({
  gloomling: 1,
  skitter: 1,
  spitter: 2,
  bulwark: 4,
});

export const ENEMY_SPAWN_WEIGHT: Readonly<Record<EnemyKindForContent, number>> = Object.freeze({
  gloomling: 5,
  skitter: 4,
  spitter: 2,
  bulwark: 1,
});

export const PACK_BUILD_LIMITS = Object.freeze({
  /** Bulwark count cap per pack by depth (3+: 2, 4: 3). */
  bulwarkPackCapByDepth: Object.freeze({ 3: 2, 4: 3 } as const),
  /** Spitter count cap = depth × 2. */
  spitterCapPerDepth: 2,
  /** Minimum budget required for a guaranteed spitter/bulwark. */
  guaranteedSpitterMinBudget: 6,
  guaranteedBulwarkMinBudget: 4,
});

export const ATTACK_ROOM_CONFIG = Object.freeze({
  maxBatchSize: 8,
  portalStep: 3,
  firstBatchTick: ROOM_TIMINGS.attackFirstBatchTick,
  batchIntervalTicks: ROOM_TIMINGS.attackBatchIntervalTicks,
  waveBeatTicks: ROOM_TIMINGS.attackWaveBeatTicks,
});

export const DEFEND_ROOM_CONFIG = Object.freeze({
  batchCountByDepth: Object.freeze({ 1: 2, 2: 3, 3: 4, 4: 4 } as const),
  minShare: 2,
  minHearthFraction: 0.4,
  minHearthBatches: 1,
  firstTelegraphTick: ROOM_TIMINGS.defendFirstTelegraphTick,
  lastTelegraphBeforeEndTicks: ROOM_TIMINGS.defendLastTelegraphBeforeEndTicks,
});

export const PUZZLE_HARASSMENT_CONFIG = Object.freeze({
  firstTelegraphTick: ROOM_TIMINGS.puzzleFirstTelegraphTick,
  batchIntervalTicks: ROOM_TIMINGS.puzzleBatchIntervalTicks,
  maxBatchSize: 2,
  maxActive: MAX_PUZZLE_HARASSMENT_ENEMIES,
  bulwarkPackCap: 1,
});

export const PUZZLE_ORDER_CONFIG = Object.freeze({
  /** Batch enemy ordering for puzzle harassment (generators §4.5). */
  batchEnemyOrder: Object.freeze(["bulwark", "spitter", "skitter", "gloomling"] as const),
});
