import { describe, expect, it } from "vitest";
import type { BotDecision, BotPolicy } from "../src/index.js";
import { runHeadlessMatch } from "../src/index.js";

const openArena = { bounds: { halfW: 10, halfD: 7 }, circles: [] };

const alwaysDashRight: BotPolicy = {
  kind: "idle",
  testOnlyAimbot: false,
  decide(): BotDecision {
    return {
      moveX: 1,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      fire: false,
      dash: true,
      interact: false,
    };
  },
};

describe("runHeadlessMatch", () => {
  it("runs idle bots to the tick budget with no events and clean invariants", () => {
    const report = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 20,
      arena: openArena,
      players: [
        { id: 1, x: -2, z: 0, policy: "idle" },
        { id: 2, x: 2, z: 0, policy: "idle" },
      ],
    });
    expect(report.outcome).toBe("timeout");
    expect(report.ticks).toBe(20);
    expect(report.seed).toBe("K7M2QX");
    expect(report.inputDelayTicks).toBe(0);
    expect(report.invariantViolations).toEqual([]);
    expect(report.eventCounts).toEqual({});
    expect(report.team).toMatchObject({
      kills: 0,
      revives: 0,
      downs: 0,
      shoveLaunches: 0,
      pinballHits: 0,
      wallBonks: 0,
    });
    expect(report.players.map((p) => p.id)).toEqual([1, 2]);
    expect(report.players[0]).toMatchObject({ x: -2, z: 0, hp: 100, maxHp: 100, status: "up" });
    expect(report.goldenHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it("drives team bots to an objective and respects simulated input delay", () => {
    const base = {
      runSeed: "K7M2QX",
      tickBudget: 12,
      arena: openArena,
      players: [{ id: 1, x: -8, z: 0, policy: "team" as const, testOnlyAimbot: true }],
      objective: { kind: "rune" as const, targetX: 0, targetZ: 0 },
    };
    const instant = runHeadlessMatch(base);
    const delayed = runHeadlessMatch({ ...base, inputDelayTicks: 2 });
    expect(instant.players[0]?.x).toBeGreaterThan(-8);
    expect(delayed.players[0]?.x).toBeGreaterThan(-8);
    expect(delayed.players[0]?.x).toBeLessThan(instant.players[0]?.x ?? 0);
    // With 2 ticks of delay, the bot does not move on ticks 0 and 1.
    const twoTicks = runHeadlessMatch({ ...base, tickBudget: 2, inputDelayTicks: 2 });
    expect(twoTicks.players[0]?.x).toBeCloseTo(-8, 10);
    expect(instant.invariantViolations).toEqual([]);
    expect(delayed.invariantViolations).toEqual([]);
  });

  it("clears an enemy with a fighter bot using dash-shove and lantern shots", () => {
    const options = {
      runSeed: "K7M2QX",
      tickBudget: 200,
      arena: openArena,
      players: [{ id: 1, x: 0, z: 0, policy: "fighter" as const, testOnlyAimbot: true }],
      enemies: [{ id: 100, kind: "gloomling" as const, x: 2.2, z: 0, hp: 30 }],
      goal: "enemies_cleared" as const,
    };
    const report = runHeadlessMatch(options);
    expect(report.outcome).toBe("goal");
    expect(report.enemiesRemaining).toBe(0);
    expect(report.invariantViolations).toEqual([]);
    expect(report.team.kills).toBe(1);
    expect(report.team.shoveLaunches).toBeGreaterThanOrEqual(1);
    expect(report.team.pinballHits).toBeGreaterThanOrEqual(0);
    expect((report.eventCounts.shove ?? 0) >= 1).toBe(true);
    expect((report.eventCounts.launch ?? 0) >= 1).toBe(true);
    expect((report.eventCounts.beam ?? 0) >= 1).toBe(true);
    expect((report.eventCounts.kill ?? 0) >= 1).toBe(true);
    expect(report.players[0]?.stats.kills).toBe(1);
    expect(report.players[0]?.stats.damageDealt).toBeGreaterThanOrEqual(30);
    // Deterministic replay: identical options produce an identical report.
    const replay = runHeadlessMatch(options);
    expect(replay).toEqual(report);
  });

  it("revives a downed ally through movement and held interact", () => {
    const base = {
      runSeed: "K7M2QX",
      tickBudget: 120,
      arena: openArena,
      players: [
        { id: 1, x: -5, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      goal: "complete_revive" as const,
    };
    const report = runHeadlessMatch(base);
    expect(report.outcome).toBe("goal");
    expect(report.invariantViolations).toEqual([]);
    expect(report.team.revives).toBe(1);
    expect(report.players[0]?.stats.revives).toBe(1);
    expect(report.players[1]?.stats.revives).toBe(0);
    const revived = report.players.find((p) => p.id === 2);
    expect(revived).toMatchObject({ status: "up", hp: 50, maxHp: 100 });
    expect(report.eventCounts.revive_complete).toBe(1);
    // Moves into revive range first (~2 ticks), then channels for 50 ticks.
    expect(report.ticks).toBeGreaterThanOrEqual(50);
    expect(report.ticks).toBeLessThanOrEqual(55);
  });

  it("applies Helping Hands revive timing and revive HP", () => {
    const report = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 80,
      arena: openArena,
      players: [
        { id: 1, x: -5, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      boons: { helping_hands: 1 },
      goal: "complete_revive",
    });
    expect(report.outcome).toBe("goal");
    const revived = report.players.find((p) => p.id === 2);
    expect(revived).toMatchObject({ status: "up", hp: 60 });
    // 1.875 s = 38 ticks + 2 approach ticks.
    expect(report.ticks).toBeLessThan(50);
  });

  it("does not stack revive speed with two revivers", () => {
    const single = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 120,
      arena: openArena,
      players: [
        { id: 1, x: -2, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      goal: "complete_revive",
    });
    const double = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 120,
      arena: openArena,
      players: [
        { id: 1, x: -2, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 3, x: -2.5, z: 0.8, policy: "team" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      goal: "complete_revive",
    });
    expect(single.outcome).toBe("goal");
    expect(double.outcome).toBe("goal");
    expect(double.team.revives).toBe(1);
    expect(double.ticks).toBe(single.ticks);
    // Credit goes to the lowest-id valid reviver.
    expect(double.players.find((p) => p.id === 1)?.stats.revives).toBe(1);
    expect(double.players.find((p) => p.id === 3)?.stats.revives).toBe(0);
    expect(double.invariantViolations).toEqual([]);
  });

  it("resets revive progress and adds a 0.3 s lock when the reviver takes damage", () => {
    const base = {
      runSeed: "K7M2QX",
      tickBudget: 160,
      arena: openArena,
      players: [
        { id: 1, x: -2, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      goal: "complete_revive" as const,
    };
    const clean = runHeadlessMatch(base);
    const interrupted = runHeadlessMatch({
      ...base,
      scriptedDamage: [{ tick: 10, playerId: 1, amount: 10 }],
    });
    expect(interrupted.outcome).toBe("goal");
    expect(interrupted.team.revives).toBe(1);
    expect(interrupted.team.downs).toBe(0);
    expect(interrupted.players[0]?.hp).toBe(90);
    // Progress resets at tick 10, plus a 6-tick lock, plus a fresh 50-tick channel.
    expect(clean.ticks).toBe(50);
    expect(interrupted.ticks).toBe(clean.ticks + 16);
    expect(interrupted.invariantViolations).toEqual([]);
  });

  it("counts downs and ends in a wipe when all players are downed", () => {
    const soloDown = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 20,
      arena: openArena,
      players: [{ id: 1, x: 0, z: 0, policy: "idle", status: "downed", hp: 0 }],
    });
    expect(soloDown.outcome).toBe("wipe");
    expect(soloDown.ticks).toBe(1);

    const scripted = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 50,
      arena: openArena,
      players: [{ id: 1, x: 0, z: 0, policy: "idle", hp: 10 }],
      scriptedDamage: [{ tick: 5, playerId: 1, amount: 50 }],
    });
    expect(scripted.outcome).toBe("wipe");
    expect(scripted.ticks).toBe(6);
    expect(scripted.team.downs).toBe(1);
    expect(scripted.players[0]?.stats.downs).toBe(1);
    expect(scripted.players[0]?.status).toBe("downed");
    expect(scripted.eventCounts.downed).toBe(1);
    expect(scripted.invariantViolations).toEqual([]);
  });

  it("emits one wall_bonk per dash that hits static geometry", () => {
    const report = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 10,
      arena: openArena,
      players: [{ id: 1, x: 8, z: 0, policy: "idle" }],
      policies: new Map([[1, alwaysDashRight]]),
    });
    expect(report.team.wallBonks).toBe(1);
    expect(report.players[0]?.stats.wallBonks).toBe(1);
    expect(report.eventCounts.wall_bonk).toBe(1);
    expect(report.invariantViolations).toEqual([]);
  });

  it("runs a scripted two-bot shove-and-revive sandbox under simulated input delay", () => {
    const options = {
      runSeed: "K7M2QX",
      tickBudget: 260,
      arena: {
        bounds: { halfW: 10, halfD: 7 },
        circles: [{ x: 0, z: 3, r: 0.8 }],
      },
      players: [
        { id: 1, x: 0, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: 0, z: -3, policy: "team" as const, testOnlyAimbot: true },
      ],
      enemies: [{ id: 100, kind: "gloomling" as const, x: 2.4, z: 0, hp: 30 }],
      inputDelayTicks: 2,
      goal: "enemies_cleared" as const,
    };
    const report = runHeadlessMatch(options);
    expect(report.outcome).toBe("goal");
    expect(report.inputDelayTicks).toBe(2);
    expect(report.enemiesRemaining).toBe(0);
    expect(report.invariantViolations).toEqual([]);
    expect(report.team.kills).toBeGreaterThanOrEqual(1);
    expect(report.team.shoveLaunches).toBeGreaterThanOrEqual(1);
    expect(report.players.every((p) => p.status === "up")).toBe(true);
    expect(runHeadlessMatch(options)).toEqual(report);

    // Same sandbox with a downed ally: delayed inputs still revive within budget.
    const reviveOptions = {
      runSeed: "K7M2QX",
      tickBudget: 120,
      arena: openArena,
      players: [
        { id: 1, x: -2, z: 0, policy: "fighter" as const, testOnlyAimbot: true },
        { id: 2, x: -2.5, z: 0, policy: "idle" as const, status: "downed" as const, hp: 0 },
      ],
      inputDelayTicks: 2,
      goal: "complete_revive" as const,
    };
    const revived = runHeadlessMatch(reviveOptions);
    expect(revived.outcome).toBe("goal");
    expect(revived.team.revives).toBe(1);
    expect(revived.invariantViolations).toEqual([]);
    expect(revived.ticks).toBe(52); // 50-tick channel + 2-tick input delay
    expect(runHeadlessMatch(reviveOptions)).toEqual(revived);
  });

  it("reports invariant violations for invalid bot decisions while sanitizing them", () => {
    const badPolicy: BotPolicy = {
      kind: "idle",
      testOnlyAimbot: false,
      decide(): BotDecision {
        return {
          moveX: 5,
          moveY: Number.NaN,
          aimX: 0,
          aimY: 0,
          fire: false,
          dash: false,
          interact: false,
        };
      },
    };
    const report = runHeadlessMatch({
      runSeed: "K7M2QX",
      tickBudget: 3,
      arena: openArena,
      players: [{ id: 1, x: 0, z: 0, policy: "idle" }],
      policies: new Map([[1, badPolicy]]),
    });
    expect(report.invariantViolations.length).toBeGreaterThan(0);
    expect(report.invariantViolations.some((v) => v.includes("invalid bot decision"))).toBe(true);
    // Out-of-range axis is clamped to 1 and NaN to 0 before simulation.
    expect(report.players[0]?.x).toBeCloseTo(0.78, 10);
    expect(report.players[0]?.z).toBe(0);
  });

  it("returns clean invariants across many ticks with mixed policies and jitter", () => {
    const report = runHeadlessMatch({
      runSeed: "fourPlayerEdge",
      tickBudget: 160,
      arena: {
        bounds: { halfW: 9, halfD: 6 },
        circles: [
          { x: 0, z: 0, r: 0.9 },
          { x: -4, z: 2, r: 0.7 },
          { x: 4, z: -2, r: 0.7 },
        ],
      },
      players: [
        { id: 1, x: -6, z: -3, policy: "fighter" },
        { id: 2, x: 6, z: 3, policy: "team" },
        { id: 3, x: 6, z: -3, policy: "fighter" },
        { id: 4, x: -6, z: 3, policy: "idle" },
      ],
      enemies: [
        { id: 101, x: 3, z: 0, hp: 30 },
        { id: 102, x: -3, z: 1, hp: 18, kind: "skitter" },
        { id: 103, x: 0, z: 4, hp: 150, kind: "bulwark" },
      ],
      goal: "none",
    });
    expect(report.outcome).toBe("timeout");
    expect(report.ticks).toBe(160);
    expect(report.invariantViolations).toEqual([]);
    expect(report.peakEnemies).toBe(3);
    expect(report.peakProjectiles).toBe(0);
    expect(report.goldenHash).toMatch(/^[0-9a-f]{8}$/);
  });

  it("rejects duplicate actor ids", () => {
    expect(() =>
      runHeadlessMatch({
        arena: openArena,
        players: [
          { id: 1, x: 0, z: 0 },
          { id: 1, x: 1, z: 0 },
        ],
      }),
    ).toThrow(/duplicate actor id/);
    expect(() =>
      runHeadlessMatch({
        arena: openArena,
        players: [{ id: 100, x: 0, z: 0 }],
        enemies: [{ id: 100, x: 3, z: 0 }],
      }),
    ).toThrow(/duplicate actor id/);
  });
});
