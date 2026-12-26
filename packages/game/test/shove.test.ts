import { describe, expect, it } from "vitest";
import type { CreateActorOptions } from "../src/index.js";
import {
  advanceLaunches,
  applyDashShoves,
  createCombatActor,
  createPlayerStatsBook,
  createTeamStatsBook,
  creditEvents,
  LAUNCH_MAX_HITS,
  LAUNCH_MAX_TICKS,
  resolveLaunchedContacts,
  shoveHitKey,
  shoveSpeedFor,
} from "../src/index.js";

// Re-export a tiny helper to keep fixtures readable.
const activeDashTest = (
  playerId: number,
  dashId: number,
  dirX: number,
  dirZ: number,
): Parameters<typeof applyDashShoves>[1][number] => ({ playerId, dashId, dirX, dirZ });

const player = (id: number, x: number, z: number, patch: Partial<CreateActorOptions> = {}) =>
  createCombatActor({ id, kind: "player", x, z, ...patch });
const enemy = (
  id: number,
  kind: CreateActorOptions["kind"],
  x: number,
  z: number,
  patch: Partial<CreateActorOptions> = {},
) => createCombatActor({ id, kind, x, z, ...patch });

const launchedGloomling = (
  id: number,
  launchedBy: number,
  patch: Partial<CreateActorOptions> = {},
): ReturnType<typeof createCombatActor> =>
  enemy(id, "gloomling", 0, 0, {
    kbX: 8,
    launchedBy,
    launchTicksRemaining: LAUNCH_MAX_TICKS - 1,
    launchHits: 0,
    launchVictims: [],
    ...patch,
  });

describe("shove formula", () => {
  it("scales speed by target mass", () => {
    expect(shoveSpeedFor(11, 0.6)).toBeCloseTo(11 / 1.15, 10);
    expect(shoveSpeedFor(11, 1)).toBeCloseTo(8.8, 10);
    expect(shoveSpeedFor(11, 6)).toBeCloseTo(4.4, 10);
  });
});

describe("applyDashShoves", () => {
  it("damages, pushes, and launches a Gloomling once per dash", () => {
    const actors = [player(1, 0, 0), enemy(100, "gloomling", 0.8, 0, { hp: 30 })];
    const first = applyDashShoves(actors, [activeDashTest(1, 1, 1, 0)], new Set());
    const gloomling = first.actors.find((a) => a.id === 100);
    expect(gloomling).toMatchObject({
      hp: 20,
      kbX: 8.8,
      kbZ: 0,
      launchedBy: 1,
      launchTicksRemaining: LAUNCH_MAX_TICKS,
      launchHits: 0,
      launchVictims: [],
      status: "up",
    });
    expect(first.newHitKeys).toEqual([shoveHitKey(1, 1, 100)]);
    expect(first.events).toEqual([
      {
        type: "shove",
        playerId: 1,
        enemyId: 100,
        damage: 10,
        speed: 8.8,
        launched: true,
        x: 0.8,
        z: 0,
      },
      { type: "launch", playerId: 1, enemyId: 100, speed: 8.8 },
    ]);

    // Same dash + enemy is ignored via alreadyHit.
    const repeat = applyDashShoves(
      first.actors,
      [activeDashTest(1, 1, 1, 0)],
      new Set(first.newHitKeys),
    );
    expect(repeat.events).toEqual([]);
    expect(repeat.newHitKeys).toEqual([]);
    expect(repeat.actors).toEqual(first.actors);

    // A new dash hits again (and resets launch state).
    const second = applyDashShoves(
      first.actors,
      [activeDashTest(1, 2, 1, 0)],
      new Set(first.newHitKeys),
    );
    const hitAgain = second.actors.find((a) => a.id === 100);
    expect(hitAgain?.hp).toBe(10);
    expect(hitAgain?.launchTicksRemaining).toBe(LAUNCH_MAX_TICKS);
    expect(second.newHitKeys).toEqual([shoveHitKey(1, 2, 100)]);
  });

  it("uses Shoulder Pads multipliers", () => {
    const result = applyDashShoves(
      [player(1, 0, 0), enemy(100, "gloomling", 0.8, 0)],
      [{ playerId: 1, dashId: 1, dirX: 1, dirZ: 0, shoveForceMult: 1.35, shoveDamageMult: 1.5 }],
      new Set(),
    );
    const target = result.actors.find((a) => a.id === 100);
    expect(target?.hp).toBe(15); // 30 - round(10 * 1.5)
    expect(target?.kbX).toBeCloseTo(8.8 * 1.35, 10);
  });

  it("pushes Bulwark without launching it", () => {
    const result = applyDashShoves(
      [player(1, 0, 0), enemy(100, "bulwark", 1.2, 0)],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const bulwark = result.actors.find((a) => a.id === 100);
    expect(bulwark).toMatchObject({
      hp: 140,
      kbX: 4.4,
      kbZ: 0,
      launchedBy: null,
      launchTicksRemaining: 0,
    });
    expect(result.events).toEqual([
      {
        type: "shove",
        playerId: 1,
        enemyId: 100,
        damage: 10,
        speed: 4.4,
        launched: false,
        x: 1.2,
        z: 0,
      },
    ]);
  });

  it("deals fixed heavy damage with no push to Big Bully and The Long Night", () => {
    const result = applyDashShoves(
      [
        player(1, 0, 0),
        enemy(100, "big_bully", 1.5, 0, { hp: 520 }),
        enemy(101, "long_night", 1.5, 0, { hp: 1600 }),
      ],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const bully = result.actors.find((a) => a.id === 100);
    const boss = result.actors.find((a) => a.id === 101);
    expect(bully).toMatchObject({ hp: 514, kbX: 0, kbZ: 0, launchedBy: null });
    expect(boss).toMatchObject({ hp: 1594, kbX: 0, kbZ: 0, launchedBy: null });
    expect(result.events.map((e) => e.type)).toEqual(["shove", "shove"]);
    expect(
      result.events.every((e) => e.type === "shove" && e.launched === false && e.speed === 0),
    ).toBe(true);
  });

  it("deals fixed 6 damage with no push or launch to Big Roller", () => {
    const result = applyDashShoves(
      [player(1, 0, 0), enemy(100, "big_roller", 1.5, 0)],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const roller = result.actors.find((a) => a.id === 100);
    expect(roller).toMatchObject({
      hp: 454,
      kbX: 0,
      kbZ: 0,
      launchedBy: null,
      launchTicksRemaining: 0,
    });
    expect(result.events).toEqual([
      {
        type: "shove",
        playerId: 1,
        enemyId: 100,
        damage: 6,
        speed: 0,
        launched: false,
        x: 1.5,
        z: 0,
      },
    ]);

    // Shoulder Pads damage multiplier does not change fixed heavy/roller shove damage.
    const boosted = applyDashShoves(
      [player(1, 0, 0), enemy(101, "big_roller", 1.5, 0)],
      [{ playerId: 1, dashId: 1, dirX: 1, dirZ: 0, shoveDamageMult: 1.5 }],
      new Set(),
    );
    expect(boosted.actors.find((a) => a.id === 101)?.hp).toBe(454);
  });

  it("caps concurrent launched enemies at 12", () => {
    const enemies = Array.from({ length: 13 }, (_, i) => enemy(100 + i, "gloomling", 0.5, 0));
    const result = applyDashShoves(
      [player(1, 0, 0), ...enemies],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const launched = result.actors.filter((a) => a.faction === "enemy" && a.launchedBy === 1);
    expect(launched.map((a) => a.id)).toEqual([
      100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111,
    ]);
    const thirteenth = result.actors.find((a) => a.id === 112);
    expect(thirteenth).toMatchObject({
      hp: 20,
      kbX: 8.8,
      launchedBy: null,
      launchTicksRemaining: 0,
    });
    expect(result.events.filter((e) => e.type === "launch")).toHaveLength(12);
  });

  it("kills a low-HP enemy without launching and credits shove + kill stats", () => {
    const result = applyDashShoves(
      [player(1, 0, 0), enemy(100, "gloomling", 0.8, 0, { hp: 5 })],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const dead = result.actors.find((a) => a.id === 100);
    expect(dead).toMatchObject({ hp: 0, status: "dead", solid: false, launchedBy: null, kbX: 0 });
    expect(result.events).toEqual([
      {
        type: "shove",
        playerId: 1,
        enemyId: 100,
        damage: 5,
        speed: 0,
        launched: false,
        x: 0.8,
        z: 0,
      },
      { type: "kill", killerId: 1, enemyId: 100, x: 0.8, z: 0 },
    ]);

    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]).toMatchObject({ damageDealt: 5, kills: 1, pinballHits: 0 });
    expect(team).toMatchObject({ kills: 1, shoveLaunches: 0, pinballHits: 0 });
  });

  it("credits launches and damage to the shover", () => {
    const result = applyDashShoves(
      [player(1, 0, 0), enemy(100, "gloomling", 0.8, 0)],
      [activeDashTest(1, 1, 1, 0)],
      new Set(),
    );
    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]?.damageDealt).toBe(10);
    expect(team.shoveLaunches).toBe(1);
  });

  it("ignores downed/out players dashing, out/dead enemies, and non-overlapping enemies", () => {
    const dashes = [activeDashTest(1, 1, 1, 0)];
    const downed = applyDashShoves(
      [player(1, 0, 0, { status: "downed", hp: 0 }), enemy(100, "gloomling", 0.5, 0)],
      dashes,
      new Set(),
    );
    expect(downed.events).toEqual([]);
    const ghostEnemy = applyDashShoves(
      [player(1, 0, 0), enemy(100, "gloomling", 0.5, 0, { status: "out" })],
      dashes,
      new Set(),
    );
    expect(ghostEnemy.events).toEqual([]);
    const far = applyDashShoves(
      [player(1, 0, 0), enemy(100, "gloomling", 3, 0)],
      dashes,
      new Set(),
    );
    expect(far.events).toEqual([]);
  });

  it("is independent of actor and dash input order", () => {
    const actors = [
      enemy(102, "gloomling", 0.6, 0),
      player(2, 0.2, 0),
      enemy(100, "gloomling", 0.4, 0),
      player(1, 0, 0),
    ];
    const dashes = [activeDashTest(2, 1, 0, 1), activeDashTest(1, 1, 1, 0)];
    const a = applyDashShoves(actors, dashes, new Set());
    const b = applyDashShoves([...actors].reverse(), [...dashes].reverse(), new Set());
    expect(a).toEqual(b);
    expect(a.actors.map((x) => x.id)).toEqual([1, 2, 100, 102]);
  });
});

describe("resolveLaunchedContacts (pinball)", () => {
  it("deals 8 to victims and 3 to the launched enemy, ending after 2 hits", () => {
    const actors = [
      launchedGloomling(100, 1, { hp: 30, launchTicksRemaining: 24 }),
      enemy(101, "skitter", 0.5, 0, { hp: 18 }),
      enemy(102, "gloomling", 0.5, 0, { hp: 30 }),
      enemy(103, "spitter", 0.5, 0, { hp: 26 }),
    ];
    const first = resolveLaunchedContacts(actors);
    expect(first.events).toEqual([
      {
        type: "pinball_hit",
        launchedBy: 1,
        attackerId: 100,
        victimId: 101,
        damage: 8,
        x: 0.5,
        z: 0,
      },
      {
        type: "pinball_hit",
        launchedBy: 1,
        attackerId: 100,
        victimId: 102,
        damage: 8,
        x: 0.5,
        z: 0,
      },
    ]);
    const attacker = first.actors.find((a) => a.id === 100);
    expect(attacker).toMatchObject({
      hp: 24,
      launchHits: LAUNCH_MAX_HITS,
      launchTicksRemaining: 0,
      launchedBy: null,
      launchVictims: [],
    });
    expect(first.actors.find((a) => a.id === 101)?.hp).toBe(10);
    expect(first.actors.find((a) => a.id === 102)?.hp).toBe(22);
    expect(first.actors.find((a) => a.id === 103)?.hp).toBe(26);

    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, first.events);
    expect(stats[1]?.pinballHits).toBe(2);
    expect(team.pinballHits).toBe(2);
  });

  it("does not hit the same victim twice in one launch", () => {
    const start = [
      launchedGloomling(100, 1, { hp: 30, launchTicksRemaining: 24 }),
      enemy(101, "gloomling", 0.5, 0),
    ];
    const first = resolveLaunchedContacts(start);
    expect(first.events).toHaveLength(1);
    const attacker = first.actors.find((a) => a.id === 100);
    expect(attacker).toMatchObject({
      launchHits: 1,
      launchedBy: 1,
      launchVictims: [101],
      launchTicksRemaining: 24,
    });
    const second = resolveLaunchedContacts(first.actors);
    expect(second.events).toEqual([]);
    expect(second.actors).toEqual(first.actors);
  });

  it("credits a pinball kill to the shover and ends launch on self-death", () => {
    const start = [
      launchedGloomling(100, 1, { hp: 2, launchTicksRemaining: 5 }),
      enemy(101, "gloomling", 0.5, 0, { hp: 5 }),
    ];
    const result = resolveLaunchedContacts(start);
    const attacker = result.actors.find((a) => a.id === 100);
    const victim = result.actors.find((a) => a.id === 101);
    expect(attacker).toMatchObject({
      hp: 0,
      status: "dead",
      solid: false,
      launchedBy: null,
      launchTicksRemaining: 0,
    });
    expect(victim).toMatchObject({ hp: 0, status: "dead", solid: false });
    expect(result.events).toEqual([
      {
        type: "pinball_hit",
        launchedBy: 1,
        attackerId: 100,
        victimId: 101,
        damage: 5,
        x: 0.5,
        z: 0,
      },
      { type: "kill", killerId: 1, enemyId: 101, x: 0.5, z: 0 },
    ]);
    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]).toMatchObject({ kills: 1, pinballHits: 1 });
    expect(team).toMatchObject({ kills: 1, pinballHits: 1 });
  });

  it("ignores non-launched or out/dead launched actors", () => {
    const idle = resolveLaunchedContacts([
      enemy(100, "gloomling", 0, 0),
      enemy(101, "gloomling", 0.2, 0),
    ]);
    expect(idle.events).toEqual([]);
    const out = resolveLaunchedContacts([
      launchedGloomling(100, 1, { status: "out" }),
      enemy(101, "gloomling", 0.2, 0),
    ]);
    expect(out.events).toEqual([]);
  });
});

describe("advanceLaunches", () => {
  it("counts down and clears launched state at zero", () => {
    const actor = launchedGloomling(100, 1, {
      launchTicksRemaining: 2,
      launchHits: 1,
      launchVictims: [101],
    });
    const one = advanceLaunches([actor])[0] ?? actor;
    expect(one).toMatchObject({
      launchTicksRemaining: 1,
      launchedBy: 1,
      launchHits: 1,
      launchVictims: [101],
    });
    const zero = advanceLaunches([one]).at(0);
    expect(zero).toMatchObject({
      launchTicksRemaining: 0,
      launchedBy: null,
      launchHits: 0,
      launchVictims: [],
    });
    const slow = launchedGloomling(102, 1, { launchTicksRemaining: 10, kbX: 0.5, kbZ: 0 });
    expect(advanceLaunches([slow])[0]).toMatchObject({
      launchTicksRemaining: 0,
      launchedBy: null,
      launchHits: 0,
      launchVictims: [],
    });
    const dead = launchedGloomling(103, 1, {
      launchTicksRemaining: 10,
      kbX: 10,
      status: "dead",
      hp: 0,
    });
    expect(advanceLaunches([dead])[0]?.launchTicksRemaining).toBe(0);
    const inactive = enemy(101, "gloomling", 0, 0);
    expect(advanceLaunches([inactive])[0]).toEqual(inactive);
  });
});
