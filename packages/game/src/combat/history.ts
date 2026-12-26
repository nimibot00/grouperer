import type { CombatActor } from "../actors.js";

export const HISTORY_TICKS = 8;
export const VIEW_TICK_MAX_REWIND = 5;

export interface EnemySnapshot {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly alive: boolean;
}

export interface EnemyHistoryEntry {
  readonly tick: number;
  readonly enemies: readonly EnemySnapshot[];
}

/** Chronological ring of the last 8 server ticks of enemy positions (C2 section 4). */
export type EnemyHistory = readonly EnemyHistoryEntry[];

export function createEnemyHistory(): EnemyHistory {
  return [];
}

/** Clamp a client viewTick to [tick - 5, tick] (never rewinds more than 5 ticks). */
export function clampViewTick(tick: number, viewTick: number): number {
  const safeTick = Math.max(0, Math.trunc(tick));
  const safeView = Number.isFinite(viewTick) ? Math.trunc(viewTick) : safeTick;
  const min = Math.max(0, safeTick - VIEW_TICK_MAX_REWIND);
  return Math.min(safeTick, Math.max(min, safeView));
}

/** Record one tick of enemy positions, retaining at most the last 8 ticks. */
export function recordEnemyHistory(
  history: EnemyHistory,
  tick: number,
  actors: readonly CombatActor[],
): EnemyHistory {
  const enemies: EnemySnapshot[] = actors
    .filter((actor) => actor.faction === "enemy")
    .map((actor) => ({
      id: actor.id,
      x: actor.x,
      z: actor.z,
      radius: actor.radius,
      alive: actor.status === "up",
    }))
    .sort((a, b) => a.id - b.id);
  const next = history.filter((entry) => entry.tick !== tick);
  next.push({ tick, enemies });
  next.sort((a, b) => a.tick - b.tick);
  while (next.length > HISTORY_TICKS) next.shift();
  return next;
}

/**
 * Pick the nearest recorded tick <= clamped viewTick. Returns null when the history has no
 * entry at or before that tick (caller falls back to current positions).
 */
export function findHistoryEntry(
  history: EnemyHistory,
  tick: number,
  viewTick: number,
): EnemyHistoryEntry | null {
  const target = clampViewTick(tick, viewTick);
  let best: EnemyHistoryEntry | null = null;
  for (const entry of history) {
    if (entry.tick <= target && (best === null || entry.tick > best.tick)) best = entry;
  }
  return best;
}

/**
 * Position used for hitscan targeting: the enemy's snapshot at the clamped viewTick when
 * present and alive there. Enemies spawned after viewTick (absent from the snapshot, or not
 * alive in it) are tested at their current position — they are never rewound into the past.
 */
export function rewoundEnemyPosition(
  actor: Readonly<CombatActor>,
  entry: EnemyHistoryEntry | null,
): { x: number; z: number; radius: number } {
  if (entry !== null) {
    const snapshot = entry.enemies.find((e) => e.id === actor.id);
    if (snapshot?.alive) {
      return { x: snapshot.x, z: snapshot.z, radius: snapshot.radius };
    }
  }
  return { x: actor.x, z: actor.z, radius: actor.radius };
}
