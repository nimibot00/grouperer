import { describe, expect, it } from "vitest";
import type { RunReport } from "../src/index.js";
import { hashValue, runHeadlessRun } from "../src/index.js";
import { NAMED_SEEDS } from "./fixtures/seeds.js";

const SEED_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function seedAt(index: number): string {
  let value = index;
  let seed = "";
  for (let i = 0; i < 6; i += 1) {
    seed = `${SEED_ALPHABET[value % SEED_ALPHABET.length] ?? "A"}${seed}`;
    value = Math.floor(value / SEED_ALPHABET.length);
  }
  return seed;
}

function validateReportInvariants(report: RunReport): void {
  expect(report.invariantViolations).toEqual([]);
  expect(report.frameStats.maxBytes).toBeLessThanOrEqual(6144);
  expect(report.frameStats.samples).toBeGreaterThan(0);
  expect(report.peakEnemies).toBeLessThanOrEqual(40);
  expect(report.peakProjectiles).toBeLessThanOrEqual(64);
  expect(report.players.length).toBe(report.playerCount);
  expect(report.roomsCleared).toBeGreaterThanOrEqual(0);
  expect(report.roomsCleared).toBeLessThanOrEqual(6);
  const nodeIds = report.nodePath.map((room) => room.nodeId);
  expect(new Set(nodeIds).size).toBe(nodeIds.length);
  for (const room of report.nodePath) {
    expect(room.ticks).toBeGreaterThan(0);
    expect(room.peakEnemies).toBeLessThanOrEqual(40);
    expect(room.peakProjectiles).toBeLessThanOrEqual(64);
    if (room.type === "defend") {
      expect(room.hearthHpMin).not.toBeNull();
    }
  }
  for (const awardId of report.players.flatMap((player) => player.awards.map((a) => a.id))) {
    expect(awardId.length).toBeGreaterThan(0);
  }
}

describe("full-run headless bots", () => {
  it("completes a 2-player seeded run through votes, rooms, rewards, elite, boss, and results", () => {
    const report = runHeadlessRun({
      seed: "K7M2QX",
      playerCount: 2,
      policies: ["team", "team"],
    });
    validateReportInvariants(report);
    expect(report.outcome).toBe("victory");
    expect(report.reason).toBe("boss_defeated");
    expect(report.seed).toBe("K7M2QX");
    expect(report.playerCount).toBe(2);
    expect(report.roomsCleared).toBe(6);
    expect(report.nodePath).toHaveLength(6);
    expect(report.nodePath.map((room) => room.type)).toEqual([
      "attack",
      "defend",
      "attack",
      "puzzle",
      "elite",
      "boss",
    ]);
    expect(new Set(report.nodePath.map((room) => room.type))).toEqual(
      new Set(["attack", "defend", "puzzle", "elite", "boss"]),
    );
    expect(report.nodePath.every((room) => room.roomPhase === "cleared")).toBe(true);
    expect(report.totalTicks).toBe(report.nodePath.reduce((sum, room) => sum + room.ticks, 0));
    expect(report.boons).toHaveLength(5);
    expect(report.boons.every((boon) => boon.tier >= 1 && boon.tier <= 3)).toBe(true);
    expect(report.team.kills).toBeGreaterThan(0);
    expect(report.players.every((player) => player.stats.kills >= 0)).toBe(true);
    expect(report.players.flatMap((player) => player.awards)).toHaveLength(
      new Set(report.players.flatMap((player) => player.awards.map((a) => a.id))).size,
    );
    expect(report.hearthMinHp).not.toBeNull();
    expect(report.frameStats.maxBytes).toBeLessThanOrEqual(6144);
    expect(report.frameStats.maxEnemies).toBeGreaterThan(0);
    expect(report.eventCounts.spawn).toBeGreaterThan(0);
    expect(report.eventCounts.room_clear).toBe(6);
  });

  it("completes 1-player and 4-player runs and handles defeats cleanly", () => {
    const solo = runHeadlessRun({ seed: "H5N8VB", playerCount: 1, policies: ["team"] });
    validateReportInvariants(solo);
    expect(solo.outcome).toBe("defeat");
    expect(solo.reason).toBe("wipe");
    expect(solo.players).toHaveLength(1);
    expect(solo.team.downs).toBeGreaterThanOrEqual(1);

    const four = runHeadlessRun({
      seed: "R9W4TC",
      playerCount: 4,
      policies: ["team", "team", "team", "team"],
    });
    validateReportInvariants(four);
    expect(four.outcome).toBe("victory");
    expect(four.reason).toBe("boss_defeated");
    expect(four.players).toHaveLength(4);
    expect(four.boons).toHaveLength(5);
    expect(four.nodePath.at(-1)?.type).toBe("boss");
  });

  it("supports mixed policy lineups and deterministic vote policies", () => {
    const mixed = runHeadlessRun({
      seed: "K7M2QX",
      playerCount: 2,
      policies: ["team", "fighter"],
    });
    validateReportInvariants(mixed);
    expect(mixed.outcome).toBe("victory");
    expect(mixed.totalTicks).toBeGreaterThan(0);

    const seededVotes = runHeadlessRun({
      seed: "K7M2QX",
      playerCount: 2,
      mapVotePolicy: "seeded",
      rewardVotePolicy: "utility",
    });
    validateReportInvariants(seededVotes);
    expect(["victory", "defeat"]).toContain(seededVotes.outcome);

    const idle = runHeadlessRun({
      seed: "K7M2QX",
      playerCount: 2,
      policies: ["idle", "idle"],
      tickBudget: 600,
    });
    validateReportInvariants(idle);
    expect(idle.outcome).toBe("defeat");
    expect(idle.reason).toBe("wipe");
  });

  it("reports deterministic timeout with partial results when the tick budget is exhausted", () => {
    const report = runHeadlessRun({
      seed: "K7M2QX",
      playerCount: 1,
      tickBudget: 100,
    });
    validateReportInvariants(report);
    expect(report.outcome).toBe("timeout");
    expect(report.reason).toBe("tick_budget");
    expect(report.totalTicks).toBe(100);
    expect(report.tickBudget).toBe(100);
    expect(report.nodePath).toHaveLength(1);
    expect(report.nodePath[0]?.roomPhase).toBe("timeout");
    expect(report.players).toHaveLength(1);
    expect(report.durationMs).toBeGreaterThan(0);
  });

  it("is deterministic and locks golden report hashes for named regression seeds", () => {
    const cases: readonly {
      seed: string;
      playerCount: 1 | 2 | 4;
      hash: string;
    }[] = [
      { seed: "K7M2QX", playerCount: 2, hash: "f7eb1b8e" },
      { seed: "R9W4TC", playerCount: 4, hash: "aab982f7" },
      { seed: "M3PX8Z", playerCount: 4, hash: "1c255aff" },
      { seed: "H5N8VB", playerCount: 1, hash: "2b9bbff7" },
      { seed: "E2E2FA", playerCount: 2, hash: "4eb42926" },
    ];
    for (const entry of cases) {
      expect(NAMED_SEEDS.some((named) => named.seed === entry.seed)).toBe(true);
      const options = {
        seed: entry.seed,
        playerCount: entry.playerCount,
        policies: Array.from({ length: entry.playerCount }, () => "team" as const),
      };
      const first = runHeadlessRun(options);
      const second = runHeadlessRun(options);
      expect(second).toEqual(first);
      expect(hashValue(first)).toBe(entry.hash);
      validateReportInvariants(first);
    }
  }, 20000);

  it("passes a 200-seed full-run batch with zero timeouts and zero invariant violations", () => {
    let victories = 0;
    let defeats = 0;
    let timeouts = 0;
    const reasons: Record<string, number> = {};
    let maxTicks = 0;
    let maxFrameBytes = 0;
    for (let i = 0; i < 200; i += 1) {
      const report = runHeadlessRun({
        seed: seedAt(1000 + i),
        playerCount: 2,
        policies: ["team", "team"],
      });
      expect(report.invariantViolations, `seed ${seedAt(1000 + i)}`).toEqual([]);
      expect(report.frameStats.maxBytes).toBeLessThanOrEqual(6144);
      if (report.outcome === "victory") victories += 1;
      else if (report.outcome === "timeout") timeouts += 1;
      else defeats += 1;
      reasons[report.reason] = (reasons[report.reason] ?? 0) + 1;
      maxTicks = Math.max(maxTicks, report.totalTicks);
      maxFrameBytes = Math.max(maxFrameBytes, report.frameStats.maxBytes);
    }
    expect(victories + defeats + timeouts).toBe(200);
    expect(timeouts).toBe(0);
    expect(victories).toBe(132);
    expect(defeats).toBe(68);
    expect(reasons).toEqual({
      boss_defeated: 132,
      hearth_destroyed: 42,
      wipe: 26,
    });
    expect(maxTicks).toBe(3899);
    expect(maxFrameBytes).toBe(1145);
  }, 60000);
});
