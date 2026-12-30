import { afterEach, describe, expect, it } from "vitest";
import { runHeadlessRun } from "../src/bots/runHeadless.js";
import {
  FAST_BALANCE,
  fastBalance,
  isFastBalanceEnabled,
  setFastBalanceEnabled,
} from "../src/content/fastBalance.js";
import { generateMap } from "../src/generators/map.js";
import { applyRunCommand, createRun } from "../src/run/engine.js";
import { generateRunRoomSpec } from "../src/run/roomSpec.js";

afterEach(() => {
  setFastBalanceEnabled(false);
});

describe("guarded E2E fast-balance profile", () => {
  it("uses the fixed valid seed, fast vote deadline and short room timings", () => {
    setFastBalanceEnabled(true);
    expect(isFastBalanceEnabled()).toBe(true);
    expect(fastBalance()).toEqual(FAST_BALANCE);
    expect(FAST_BALANCE.seed).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);

    const run = createRun({
      roomCode: "FAST01",
      nowMs: 0,
      players: [{ id: "p1", name: "Ada" }],
    });
    const started = applyRunCommand(run, { type: "game:start", playerId: "p1" }, 100);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.state.runSeed).toBe(FAST_BALANCE.seed);
    expect(started.state.vote?.deadlineMs).toBe(100 + FAST_BALANCE.voteDeadlineMs);
  });

  it("shrinks attack, defend and puzzle encounters and keeps all rules active", () => {
    setFastBalanceEnabled(true);
    const map = generateMap(FAST_BALANCE.seed);
    const node = map.nodes.find(
      (candidate) => candidate.layer === 1 && candidate.type === "attack",
    );
    if (node === undefined) throw new Error("fast seed missing layer-1 attack node");
    const attack = generateRunRoomSpec(FAST_BALANCE.seed, node, 2);
    expect(attack.encounter.kind).toBe("attack");
    if (attack.encounter.kind === "attack") {
      expect(attack.encounter.waves).toHaveLength(1);
      expect(attack.encounter.waves[0]?.batches[0]?.enemies).toMatchObject({
        gloomling: FAST_BALANCE.attackEnemyCount,
      });
    }

    const defendNode = map.nodes.find((candidate) => candidate.type === "defend");
    if (defendNode !== undefined) {
      const defend = generateRunRoomSpec(FAST_BALANCE.seed, defendNode, 2);
      expect(defend.encounter.kind).toBe("defend");
      if (defend.encounter.kind === "defend") {
        expect(defend.encounter.durationTicks).toBe(FAST_BALANCE.defendDurationTicks);
      }
    }

    const puzzleNode = map.nodes.find((candidate) => candidate.type === "puzzle");
    if (puzzleNode !== undefined) {
      const puzzle = generateRunRoomSpec(FAST_BALANCE.seed, puzzleNode, 2);
      if (puzzle.puzzle?.kind === "rune") {
        expect(puzzle.puzzle.sequence).toHaveLength(FAST_BALANCE.runeSequenceLength);
      }
      expect(puzzle.encounter.kind).toBe("puzzle_harass");
      if (puzzle.encounter.kind === "puzzle_harass") {
        expect(puzzle.encounter.batches[0]?.atTick).toBe(0);
        expect(puzzle.encounter.batches[1]?.atTick).toBe(FAST_BALANCE.harassIntervalTicks);
        expect(puzzle.encounter.batches[0]?.enemies.gloomling).toBe(FAST_BALANCE.harassEnemyCount);
      }
    }
  });

  it("completes a headless run much faster under the profile and resets when disabled", () => {
    setFastBalanceEnabled(true);
    const fast = runHeadlessRun({ seed: FAST_BALANCE.seed, playerCount: 2 });
    expect(fast.outcome).toBe("victory");
    expect(fast.invariantViolations).toEqual([]);
    expect(fast.frameStats.maxBytes).toBeLessThanOrEqual(6144);
    expect(fast.roomPath.length).toBe(6);
    expect(fast.totalTicks).toBeLessThan(12_000);

    setFastBalanceEnabled(false);
    expect(isFastBalanceEnabled()).toBe(false);
    expect(fastBalance()).toBeNull();
    const normalRun = createRun({
      roomCode: "NORM01",
      nowMs: 0,
      players: [{ id: "p1", name: "Ada" }],
    });
    const normalStart = applyRunCommand(normalRun, { type: "game:start", playerId: "p1" }, 100);
    expect(normalStart.ok).toBe(true);
    if (normalStart.ok) {
      expect(normalStart.state.runSeed).not.toBe(FAST_BALANCE.seed);
      expect(normalStart.state.vote?.deadlineMs).toBe(100 + 20_000);
    }
  }, 30_000);
});
