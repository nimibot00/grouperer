import { describe, expect, it } from "vitest";
import {
  clampViewTick,
  createCombatActor,
  createEnemyHistory,
  findHistoryEntry,
  HISTORY_TICKS,
  recordEnemyHistory,
  rewoundEnemyPosition,
  VIEW_TICK_MAX_REWIND,
} from "../src/index.js";

const enemy = (id: number, x: number, z: number, status: "up" | "dead" = "up") =>
  createCombatActor({ id, kind: "gloomling", x, z, status, hp: status === "dead" ? 0 : 30 });

describe("enemy history ring", () => {
  it("records ticks in order, replaces duplicate ticks, and keeps the last 8", () => {
    let history = createEnemyHistory();
    for (let tick = 0; tick < 12; tick += 1) {
      history = recordEnemyHistory(history, tick, [enemy(100, tick, 0)]);
    }
    expect(history.map((e) => e.tick)).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
    expect(history).toHaveLength(HISTORY_TICKS);

    history = recordEnemyHistory(history, 11, [enemy(100, 99, 1)]);
    expect(history).toHaveLength(HISTORY_TICKS);
    expect(history.filter((e) => e.tick === 11)).toHaveLength(1);
    expect(history.at(-1)?.enemies[0]).toMatchObject({ id: 100, x: 99, z: 1, alive: true });
  });

  it("keeps player actors out of the enemy snapshot and sorts by id", () => {
    const history = recordEnemyHistory(createEnemyHistory(), 3, [
      enemy(102, 2, 0),
      createCombatActor({ id: 1, kind: "player", x: 0, z: 0 }),
      enemy(100, 1, 0),
      enemy(101, 3, 0, "dead"),
    ]);
    const entry = history[0];
    expect(entry?.tick).toBe(3);
    expect(entry?.enemies.map((e) => e.id)).toEqual([100, 101, 102]);
    expect(entry?.enemies.find((e) => e.id === 101)?.alive).toBe(false);
  });
});

describe("clampViewTick", () => {
  it("clamps to [tick - 5, tick] and >= 0", () => {
    expect(VIEW_TICK_MAX_REWIND).toBe(5);
    expect(clampViewTick(20, 20)).toBe(20);
    expect(clampViewTick(20, 18)).toBe(18);
    expect(clampViewTick(20, 15)).toBe(15);
    expect(clampViewTick(20, 14)).toBe(15);
    expect(clampViewTick(20, -3)).toBe(15);
    expect(clampViewTick(20, 999)).toBe(20);
    expect(clampViewTick(3, 0)).toBe(0);
    expect(clampViewTick(3, -10)).toBe(0);
    expect(clampViewTick(20, 18.9)).toBe(18);
    expect(clampViewTick(20, Number.NaN)).toBe(20);
  });
});

describe("findHistoryEntry and rewoundEnemyPosition", () => {
  it("picks the nearest recorded tick at or before the clamped viewTick", () => {
    let history = createEnemyHistory();
    for (let tick = 10; tick <= 17; tick += 1) {
      history = recordEnemyHistory(history, tick, [enemy(100, tick, 0)]);
    }
    expect(findHistoryEntry(history, 17, 17)?.tick).toBe(17);
    expect(findHistoryEntry(history, 17, 14)?.tick).toBe(14);
    // Below the clamp floor -> max 5-tick rewind.
    expect(findHistoryEntry(history, 17, 1)?.tick).toBe(12);
    expect(findHistoryEntry(history, 17, 999)?.tick).toBe(17);
    expect(findHistoryEntry(history, 17, 11.7)?.tick).toBe(12); // 11.7 truncates below the floor -> tick 12
    // Gaps in history pick the nearest recorded tick <= target.
    const gapped = history.filter((e) => e.tick !== 14);
    expect(findHistoryEntry(gapped, 17, 14)?.tick).toBe(13);
    // Nothing recorded at or before target (history starts after the clamped viewTick).
    expect(findHistoryEntry(history, 4, 4)).toBeNull();
  });

  it("uses the snapshot when present and alive, falling back to current position", () => {
    const history = recordEnemyHistory(createEnemyHistory(), 5, [
      enemy(100, 4, 0),
      enemy(101, 7, 0, "dead"),
    ]);
    const entry = findHistoryEntry(history, 5, 5);
    const moved = enemy(100, 9, 3);
    expect(rewoundEnemyPosition(moved, entry)).toEqual({ x: 4, z: 0, radius: moved.radius });

    // Spawned after viewTick (absent from snapshot) -> current position.
    const spawned = enemy(200, 6, 2);
    expect(rewoundEnemyPosition(spawned, entry)).toEqual({ x: 6, z: 2, radius: spawned.radius });

    // Dead in the snapshot -> current position fallback.
    const revived = enemy(101, 8, 1);
    expect(rewoundEnemyPosition(revived, entry)).toEqual({ x: 8, z: 1, radius: revived.radius });

    expect(rewoundEnemyPosition(moved, null)).toEqual({ x: 9, z: 3, radius: moved.radius });
  });
});
