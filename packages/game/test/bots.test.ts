import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type {
  BotDecision,
  BotEnemyView,
  BotPlayerView,
  BotView,
  CreateActorOptions,
} from "../src/index.js";
import {
  botEnemyView,
  botPlayerView,
  createBotPolicy,
  createCombatActor,
  NEUTRAL_BOT_DECISION,
} from "../src/index.js";

const geometry: StaticGeometry = { bounds: { halfW: 20, halfD: 20 }, circles: [] };

function playerView(
  id: number,
  x: number,
  z: number,
  patch: Partial<BotPlayerView> = {},
): BotPlayerView {
  const actor = createCombatActor({
    id,
    kind: "player",
    x,
    z,
    ...(patch as Partial<CreateActorOptions>),
  });
  return {
    ...botPlayerView(actor, {
      dashCooldownTicks: patch.dashCooldownTicks ?? 0,
      dashTicksRemaining: patch.dashTicksRemaining ?? 0,
      dashIFrameTicksRemaining: patch.dashIFrameTicksRemaining ?? 0,
    }),
    ...patch,
  };
}

function enemyView(
  id: number,
  x: number,
  z: number,
  patch: Partial<BotEnemyView> = {},
): BotEnemyView {
  const actor = createCombatActor({ id, kind: patch.kind ?? "gloomling", x, z });
  return { ...botEnemyView(actor), ...patch };
}

function makeView(patch: Partial<BotView> & { selfId?: number } = {}): BotView {
  const selfId = patch.selfId ?? 1;
  const players = patch.players ?? [playerView(selfId, 0, 0)];
  return {
    tick: patch.tick ?? 0,
    selfId,
    players,
    enemies: patch.enemies ?? [],
    geometry: patch.geometry ?? geometry,
    ...(patch.telegraphs !== undefined ? { telegraphs: patch.telegraphs } : {}),
    ...(patch.objective !== undefined ? { objective: patch.objective } : {}),
  };
}

function angleOf(decision: BotDecision): number {
  return Math.atan2(decision.aimY, decision.aimX);
}

function expectFiniteDecision(decision: BotDecision): void {
  for (const key of ["moveX", "moveY", "aimX", "aimY"] as const) {
    expect(Number.isFinite(decision[key])).toBe(true);
    expect(Math.abs(decision[key])).toBeLessThanOrEqual(1);
  }
  expect(typeof decision.fire).toBe("boolean");
  expect(typeof decision.dash).toBe("boolean");
  expect(typeof decision.interact).toBe("boolean");
}

describe("bot views", () => {
  it("maps CombatActors to read-only bot views", () => {
    const actor = createCombatActor({ id: 2, kind: "skitter", x: 3, z: -1 });
    const enemy = botEnemyView(actor);
    expect(enemy).toMatchObject({
      id: 2,
      kind: "skitter",
      x: 3,
      z: -1,
      radius: 0.42,
      hp: 18,
      maxHp: 18,
      status: "up",
      solid: true,
      launchedBy: null,
      launchTicksRemaining: 0,
      windupTicksRemaining: 0,
    });
    const playerActor = createCombatActor({ id: 1, kind: "player", x: 0, z: 0 });
    const view = botPlayerView(playerActor, {
      dashCooldownTicks: 12,
      dashTicksRemaining: 2,
      dashIFrameTicksRemaining: 1,
    });
    expect(view).toMatchObject({
      id: 1,
      x: 0,
      z: 0,
      radius: 0.55,
      hp: 100,
      maxHp: 100,
      status: "up",
      solid: true,
      dashCooldownTicks: 12,
      dashTicksRemaining: 2,
      dashIFrameTicksRemaining: 1,
    });
  });
});

describe("idle policy", () => {
  it("always returns the neutral decision", () => {
    const idle = createBotPolicy("idle");
    expect(idle.kind).toBe("idle");
    expect(idle.testOnlyAimbot).toBe(false);
    expect(idle.decide(makeView({ enemies: [enemyView(100, 3, 0)] }))).toBe(NEUTRAL_BOT_DECISION);
    expect(NEUTRAL_BOT_DECISION).toEqual({
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      fire: false,
      dash: false,
      interact: false,
    });
  });
});

describe("fighter policy", () => {
  it("aims exactly at the nearest enemy with testOnlyAimbot and fires", () => {
    const fighter = createBotPolicy("fighter", { seed: "aim", testOnlyAimbot: true });
    expect(fighter.testOnlyAimbot).toBe(true);
    const decision = fighter.decide(
      makeView({
        enemies: [enemyView(100, 3, 4), enemyView(101, 8, 0)],
      }),
    );
    expectFiniteDecision(decision);
    expect(decision.fire).toBe(true);
    expect(decision.aimX).toBeCloseTo(0.6, 10);
    expect(decision.aimY).toBeCloseTo(0.8, 10);
    // Distance 5 is in the 4-7 band -> strafe perpendicular to the target direction.
    expect(decision.moveX * 0.6 + decision.moveY * 0.8).toBeCloseTo(0, 10);
    expect(Math.hypot(decision.moveX, decision.moveY)).toBeCloseTo(1, 10);
  });

  it("breaks nearest-enemy ties by lowest id", () => {
    const fighter = createBotPolicy("fighter", { testOnlyAimbot: true });
    const decision = fighter.decide(
      makeView({ enemies: [enemyView(102, 0, -5), enemyView(100, 0, 5)] }),
    );
    expect(decision.aimX).toBeCloseTo(0, 10);
    expect(decision.aimY).toBeCloseTo(1, 10);
  });

  it("applies seeded aim jitter when testOnlyAimbot is off", () => {
    const a = createBotPolicy("fighter", { seed: "jitter-seed" });
    const b = createBotPolicy("fighter", { seed: "jitter-seed" });
    const view = makeView({ enemies: [enemyView(100, 8, 0)] });
    const da = a.decide(view);
    const db = b.decide(view);
    expect(da).toEqual(db);
    expect(da.fire).toBe(true);
    expect(Math.abs(angleOf(da))).toBeLessThanOrEqual(0.036);
    expect(Math.abs(angleOf(da))).toBeGreaterThan(0);
    const exact = createBotPolicy("fighter", { seed: "jitter-seed", testOnlyAimbot: true }).decide(
      view,
    );
    expect(angleOf(exact)).toBe(0);
  });

  it("moves closer when far, backs away when too close, and dashes to shove when in range", () => {
    const far = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(
      makeView({ enemies: [enemyView(100, 12, 0)] }),
    );
    expect(far.moveX).toBeCloseTo(1, 10);
    expect(far.dash).toBe(false);

    const close = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(
      makeView({ enemies: [enemyView(100, 2, 0)] }),
    );
    expect(close.moveX).toBeCloseTo(1, 10);
    expect(close.dash).toBe(true);

    const tooClose = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(
      makeView({ enemies: [enemyView(100, 3.5, 0)] }),
    );
    // 3.5 <= 3.4? no, so combat kite: dist < 4 -> away.
    expect(tooClose.moveX).toBeCloseTo(-1, 10);
    expect(tooClose.dash).toBe(false);

    const mid = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(
      makeView({ enemies: [enemyView(100, 5, 0)] }),
    );
    expect(Math.abs(mid.moveX)).toBeLessThan(1e-9);
    expect(Math.abs(mid.moveY)).toBeCloseTo(1, 10);
  });

  it("dashes away from a telegraph when dash is ready, otherwise walks out", () => {
    const view = makeView({
      players: [playerView(1, 1, 0)],
      enemies: [enemyView(100, 6, 0)],
      telegraphs: [{ x: 0, z: 0, radius: 3 }],
    });
    const ready = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(view);
    expect(ready.dash).toBe(true);
    expect(ready.moveX).toBeCloseTo(1, 10);
    expect(ready.moveY).toBeCloseTo(0, 10);

    const onCooldown = createBotPolicy("fighter", { testOnlyAimbot: true }).decide(
      makeView({
        players: [playerView(1, 1, 0, { dashCooldownTicks: 10 })],
        enemies: [enemyView(100, 6, 0)],
        telegraphs: [{ x: 0, z: 0, radius: 3 }],
      }),
    );
    expect(onCooldown.dash).toBe(false);
    expect(onCooldown.moveX).toBeCloseTo(1, 10);
  });

  it("revives a nearby downed ally while holding interact, and fires if enemies remain", () => {
    const fighter = createBotPolicy("fighter", { testOnlyAimbot: true });
    const downed = createBotActorView(2, 2, 0, "downed");
    const decision = fighter.decide(
      makeView({
        players: [playerView(1, 0, 0), downed],
        enemies: [enemyView(100, 6, 0)],
      }),
    );
    expect(decision.interact).toBe(true);
    expect(decision.moveX).toBe(0);
    expect(decision.moveY).toBe(0);
    expect(decision.fire).toBe(true);
    expect(decision.aimX).toBeCloseTo(1, 10);
  });

  it("approaches a distant downed ally when no enemies remain", () => {
    const fighter = createBotPolicy("fighter", { testOnlyAimbot: true });
    const downed = createBotActorView(2, 5, 0, "downed");
    const approach = fighter.decide(makeView({ players: [playerView(1, 0, 0), downed] }));
    expect(approach.moveX).toBeCloseTo(1, 10);
    expect(approach.interact).toBe(false);
    expect(approach.fire).toBe(false);

    // Fighter does not abandon a fight for a distant downed ally.
    const fighting = fighter.decide(
      makeView({
        players: [playerView(1, 0, 0), downed],
        enemies: [enemyView(100, 10, 0)],
      }),
    );
    expect(fighting.interact).toBe(false);
    expect(fighting.moveX).toBeCloseTo(1, 10);
    expect(fighting.fire).toBe(true);
  });

  it("stays neutral when missing, downed, or out", () => {
    const fighter = createBotPolicy("fighter");
    expect(fighter.decide(makeView({ players: [] }))).toEqual(NEUTRAL_BOT_DECISION);
    expect(
      fighter.decide(
        makeView({
          players: [playerView(1, 0, 0, { status: "downed", hp: 0, solid: true })],
          enemies: [enemyView(100, 3, 0)],
        }),
      ),
    ).toEqual(NEUTRAL_BOT_DECISION);
    expect(
      fighter.decide(
        makeView({
          players: [playerView(1, 0, 0, { status: "out", hp: 0, solid: false })],
        }),
      ),
    ).toEqual(NEUTRAL_BOT_DECISION);
  });
});

function createBotActorView(
  id: number,
  x: number,
  z: number,
  status: "downed" | "out",
): BotPlayerView {
  return playerView(id, x, z, { status, hp: 0, solid: status === "downed" });
}

describe("team policy", () => {
  it("moves to an objective target and holds interact when requested", () => {
    const team = createBotPolicy("team", { testOnlyAimbot: true });
    const view = makeView({
      players: [playerView(1, 0, 0)],
      objective: { kind: "ember", targetX: 6, targetZ: 0, interact: true },
    });
    const moving = team.decide(view);
    expect(moving.moveX).toBeCloseTo(1, 10);
    expect(moving.interact).toBe(false);

    const near = team.decide(
      makeView({
        players: [playerView(1, 5.8, 0)],
        objective: { kind: "ember", targetX: 6, targetZ: 0, interact: true, standRadius: 0.4 },
      }),
    );
    expect(near.moveX).toBe(0);
    expect(near.interact).toBe(true);

    const done = team.decide(
      makeView({
        players: [playerView(1, 6, 0)],
        objective: { kind: "rune", targetX: 6, targetZ: 0, standRadius: 0.5 },
      }),
    );
    expect(done.moveX).toBe(0);
    expect(done.moveY).toBe(0);
    expect(done.interact).toBe(false);
  });

  it("prioritizes reviving a downed ally over the objective", () => {
    const team = createBotPolicy("team", { testOnlyAimbot: true });
    const decision = team.decide(
      makeView({
        players: [playerView(1, 0, 0), createBotActorView(2, 4, 0, "downed")],
        enemies: [enemyView(100, 8, 0)],
        objective: { kind: "rune", targetX: -8, targetZ: 0 },
      }),
    );
    expect(decision.moveX).toBeCloseTo(1, 10);
    expect(decision.interact).toBe(false);
    expect(decision.fire).toBe(true);

    const inRange = team.decide(
      makeView({
        players: [playerView(1, 0, 0), createBotActorView(2, 2, 0, "downed")],
        objective: { kind: "rune", targetX: -8, targetZ: 0 },
      }),
    );
    expect(inRange.interact).toBe(true);
    expect(inRange.moveX).toBe(0);
  });

  it("still aims and fires at enemies while moving to the objective", () => {
    const team = createBotPolicy("team", { testOnlyAimbot: true });
    const decision = team.decide(
      makeView({
        players: [playerView(1, 0, 0)],
        enemies: [enemyView(100, 0, 6)],
        objective: { kind: "defend", targetX: 0, targetZ: -5 },
      }),
    );
    expect(decision.moveY).toBeCloseTo(-1, 10);
    expect(decision.aimY).toBeCloseTo(1, 10);
    expect(decision.fire).toBe(true);
  });

  it("acts as a fighter when no objective exists and is deterministic per seed", () => {
    const view = makeView({
      players: [playerView(1, 0, 0)],
      enemies: [enemyView(100, 12, 0)],
    });
    const a = createBotPolicy("team", { seed: "team-a" });
    const b = createBotPolicy("team", { seed: "team-a" });
    const first = a.decide(view);
    const second = b.decide(view);
    expect(first).toEqual(second);
    expect(first.moveX).toBeCloseTo(1, 10);
    expect(first.fire).toBe(true);
  });
});
