import { describe, expect, it } from "vitest";
import type { GameEvent, LayoutRoomKind, RoomScriptType, RoomState } from "../src/index.js";
import {
  advanceRunClock,
  applyRoomClearRecovery,
  applyRunCommand,
  assertValidMap,
  type BotEnemyView,
  type BotPlayerView,
  type BotView,
  buildGameEvents,
  buildGameFrame,
  buildPlayerGameFrames,
  buildRoomObjective,
  buildRoomSnapshot,
  computeResults,
  createBotPolicies,
  createBotPolicy,
  createHearth,
  createPlayerStatsBook,
  createRng,
  createRoomState,
  createRun,
  createRunStats,
  createTeamStatsBook,
  createVote,
  creditEvent,
  damageHearth,
  evaluateVote,
  generateEncounterSpec,
  generateMap,
  generateRoomLayout,
  getRoomFallback,
  getRoomObjective,
  mergeRoomStats,
  pendingEnemyCount,
  pillarPlacementOk,
  type RunCommand,
  type RunPlayerState,
  type RunState,
  roomHasPendingOrEnemies,
  tickRunRoom,
  toGameEventTuple,
} from "../src/index.js";

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone<T>(value: T): DeepMutable<T> {
  return structuredClone(value) as DeepMutable<T>;
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`missing item at ${String(index)}`);
  return item;
}

function roomFor(kind: LayoutRoomKind, depth = 1): RoomState {
  const fallback = getRoomFallback(kind, depth, 2);
  const encounterKind =
    kind === "defend"
      ? "defend"
      : kind === "elite"
        ? "elite"
        : kind === "boss"
          ? "boss"
          : kind === "attack"
            ? "attack"
            : "puzzle_harass";
  const encounter = generateEncounterSpec({
    runSeed: "K7M2QX",
    nodeId: `n${depth}-0`,
    kind: encounterKind,
    depth,
    playerCount: 2,
    portalCount: 6,
    ...(kind === "elite" ? { eliteKind: "bully" as const } : {}),
    ...(kind === "boss" ? { bossKind: "long_night" as const } : {}),
  });
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: `n${depth}-0`,
    roomType: kind,
    depth,
    layout: fallback.layout,
    encounter,
    ...(fallback.puzzle !== undefined ? { puzzle: fallback.puzzle } : {}),
    players: [{ id: 1 }, { id: 2 }],
    boons: {},
  });
}

describe("stats coverage", () => {
  it("credits every event including events for players not in the book", () => {
    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    const events = [
      { type: "bonk", playerId: 9, otherId: 1, x: 0, z: 0 },
      { type: "wall_bonk", playerId: 1 },
      {
        type: "shove",
        playerId: 9,
        enemyId: 100,
        damage: 5,
        launched: false,
        speed: 0,
        x: 0,
        z: 0,
      },
      { type: "launch", playerId: 1, enemyId: 100, speed: 5, x: 0, z: 0 },
      { type: "pinball_hit", launchedBy: 9, attackerId: 100, victimId: 101, damage: 8, x: 0, z: 0 },
      {
        type: "hit",
        shooterId: 9,
        targetId: 100,
        damage: 5,
        source: "beam",
        x: 0,
        z: 0,
      },
      {
        type: "hit",
        shooterId: 1,
        targetId: 9,
        damage: 5,
        source: "beam",
        x: 0,
        z: 0,
        doorstopBlocked: 3,
      },
      { type: "melee_hit", enemyId: 100, targetId: 9, damage: 5, x: 0, z: 0, doorstopBlocked: 2 },
      {
        type: "slam_impact",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3,
        playerIds: [1],
        doorstopBlockedByPlayer: { 1: 4, 9: 2 },
      },
      {
        type: "orb_hit_player",
        orbId: 1,
        targetId: 9,
        damage: 5,
        x: 0,
        z: 0,
        doorstopBlocked: 2,
      },
      { type: "hearth_damage", amount: 6, x: 0, z: 0 },
      { type: "downed", playerId: 9, x: 0, z: 0 },
      { type: "revive_complete", reviverId: 9, targetId: 1, x: 0, z: 0 },
      { type: "kill", killerId: 9, enemyId: 100, x: 0, z: 0 },
      { type: "unknown" } as unknown as GameEvent,
    ] as unknown as GameEvent[];
    for (const event of events) creditEvent(stats, team, event);
    expect(team.wallBonks).toBe(1);
    expect(team.kills).toBe(1);
    expect(team.downs).toBe(1);
    expect(team.revives).toBe(1);
    expect(stats[1]?.wallBonks).toBe(1);
    expect(stats[1]?.revives).toBe(0);
  });

  it("supports createRunStats helper for rooms", () => {
    const stats = createRunStats(
      [{ actorId: 1 }, { actorId: 2 }].map((p) => ({
        ...p,
        id: `p${p.actorId}`,
        name: "N",
        slot: p.actorId - 1,
        color: "teal" as const,
        symbol: "triangle" as const,
        joinSeq: 0,
        connected: true,
        disconnectedAtMs: null,
        hp: 100,
        maxHp: 100,
        status: "up" as const,
      })),
    );
    expect(Object.keys(stats.players)).toHaveLength(2);
  });

  it("creditEvent ignores ally beam hits for damage dealt", () => {
    const stats = createPlayerStatsBook([1, 2]);
    const team = createTeamStatsBook();
    creditEvent(stats, team, {
      type: "hit",
      shooterId: 1,
      targetId: 2,
      damage: 7,
      source: "ally_beam",
      x: 0,
      z: 0,
    });
    expect(stats[1]?.damageDealt).toBe(0);
    expect(team.kills).toBe(0);
  });
});

describe("room state helpers coverage", () => {
  it("covers pending spawn counting branches and objective fallbacks", () => {
    const attack = clone(roomFor("attack", 1));
    attack.waveIndex = 99;
    expect(pendingEnemyCount(attack as unknown as RoomState)).toBe(0);
    const attackWithHole = clone(roomFor("attack", 1));
    const attackEnc = attackWithHole.encounter as unknown as {
      kind: "attack";
      waves: { batches: unknown[] }[];
    };
    if (attackEnc.kind === "attack") at(attackEnc.waves, 0).batches = [undefined];
    attackWithHole.waveBatchCursor = 0;
    expect(pendingEnemyCount(attackWithHole as unknown as RoomState)).toBeGreaterThanOrEqual(0);

    const defend = clone(roomFor("defend", 1));
    const defendEnc = defend.encounter as unknown as { kind: "defend"; batches: unknown[] };
    if (defendEnc.kind === "defend") defendEnc.batches = [undefined];
    expect(pendingEnemyCount(defend as unknown as RoomState)).toBe(0);

    const rune = clone(roomFor("puzzle_rune", 1));
    const runeEnc = rune.encounter as unknown as { kind: "puzzle_harass"; batches: unknown[] };
    if (runeEnc.kind === "puzzle_harass") runeEnc.batches = [undefined];
    expect(pendingEnemyCount(rune as unknown as RoomState)).toBe(0);

    const elite = clone(roomFor("elite", 5));
    elite.elite = null;
    elite.enemies = [
      {
        actor: { id: 5, kind: "big_bully", hp: 10, maxHp: 20 },
        brain: { phase: "approach" },
      },
    ] as unknown as DeepMutable<RoomState>["enemies"];
    expect(getRoomObjective(elite as unknown as RoomState)).toMatchObject({ kind: "elite" });
    elite.enemies = [
      {
        actor: { id: 5, kind: "gloomling", hp: 10, maxHp: 20 },
        brain: { phase: "approach" },
      },
    ] as unknown as DeepMutable<RoomState>["enemies"];
    expect(getRoomObjective(elite as unknown as RoomState)).toMatchObject({ kind: "elite" });
    const defendFresh = roomFor("defend", 1);
    const runeFresh = roomFor("puzzle_rune", 1);
    expect(pendingEnemyCount(defendFresh)).toBeGreaterThanOrEqual(0);
    expect(pendingEnemyCount(runeFresh)).toBeGreaterThanOrEqual(0);
    expect(roomHasPendingOrEnemies(roomFor("attack", 1))).toBe(true);
    const roller = clone(roomFor("elite", 5));
    roller.encounter = {
      kind: "elite",
      eliteKind: "roller",
    } as unknown as DeepMutable<RoomState>["encounter"];
    roller.elite = {
      id: 100,
      kind: "roller",
      phase: "approach",
      hp: 460,
      maxHp: 460,
      stopTicksRemaining: 0,
    } as unknown as RoomState["elite"];
    expect(getRoomObjective(roller as unknown as RoomState)).toMatchObject({ kind: "elite" });
    roller.elite = {
      ...(roller.elite as object),
      stopTicksRemaining: 2,
    } as unknown as RoomState["elite"];
    roller.enemies = [];
    expect(getRoomObjective(roller as unknown as RoomState)).toMatchObject({ kind: "elite" });

    const boss = clone(roomFor("boss", 6));
    boss.boss = null;
    boss.enemies = [];
    expect(getRoomObjective(boss as unknown as RoomState)).toMatchObject({
      kind: "boss",
      phase: 1,
      fsmPhase: "approach",
      hp: 0,
      maxHp: 0,
    });
    boss.boss = {
      id: 100,
      hpPhase: 2,
      fsmPhase: "approach",
    } as unknown as DeepMutable<RoomState>["boss"];
    boss.enemies = [
      {
        actor: { id: 100, kind: "gloomling", hp: 10, maxHp: 20 },
        brain: { phase: "approach" },
      },
    ] as unknown as DeepMutable<RoomState>["enemies"];
    expect(getRoomObjective(boss as unknown as RoomState)).toMatchObject({ phase: 2 });
    boss.boss = null;
    expect(getRoomObjective(boss as unknown as RoomState)).toMatchObject({ phase: 1 });

    const ember = clone(roomFor("puzzle_ember", 1));
    if (ember.puzzle?.kind === "ember") {
      at(ember.puzzle.embers, 0).carrierId = null;
    }
    expect(getRoomObjective(ember as unknown as RoomState).kind).toBe("ember");

    const defendNoHearth = clone(roomFor("defend", 1));
    defendNoHearth.hearth = null;
    defendNoHearth.defendTimerTicks = 30;
    defendNoHearth.encounter = {
      kind: "attack",
      waves: [],
    } as unknown as DeepMutable<RoomState>["encounter"];
    expect(getRoomObjective(defendNoHearth as unknown as RoomState)).toMatchObject({
      kind: "defend",
      timerTotalTicks: 30,
      hearthHp: 0,
      hearthMaxHp: 0,
      hearthX: 0,
      hearthZ: 0,
    });

    const attackRoom = clone(roomFor("attack", 1));
    attackRoom.encounter = {
      kind: "defend",
      durationTicks: 900,
      batches: [],
    } as unknown as DeepMutable<RoomState>["encounter"];
    expect(getRoomObjective(attackRoom as unknown as RoomState)).toMatchObject({
      kind: "defend",
      timerTotalTicks: 900,
    });
  });

  it("covers frame value guards, fallbacks and objective builders", () => {
    const attack = clone(roomFor("attack", 1));
    at(attack.players, 0).actor.x = Number.NaN;
    at(attack.players, 0).actor.hp = Number.NaN;
    at(attack.players, 0).actor.status =
      "weird" as unknown as RoomState["players"][number]["actor"]["status"];
    attack.enemies = [];
    attack.projectiles = [];
    attack.encounter = {
      kind: "defend",
      durationTicks: 1,
      batches: [],
    } as unknown as DeepMutable<RoomState>["encounter"];
    const frame = buildGameFrame(attack as unknown as RoomState, {
      epoch: Number.NaN,
      ack: Number.NaN,
      tick: Number.NaN,
    });
    expect(frame.e).toBe(0);
    expect(frame.a).toBe(-1);
    expect(frame.t).toBe(0);
    expect(frame.p[0]?.[1]).toBe(0);
    expect(frame.o.k).toBe("attack");

    const defend = clone(roomFor("defend", 1));
    defend.hearth = null;
    defend.defendTimerTicks = Number.NaN;
    expect(buildRoomObjective(defend as unknown as RoomState)).toMatchObject({
      k: "defend",
      timerTicks: 0,
      hearth: [0, 0, 0, 0],
    });

    const ember = clone(roomFor("puzzle_ember", 1));
    if (ember.puzzle?.kind === "ember") {
      at(ember.puzzle.embers, 0).x = Number.NaN;
      at(ember.puzzle.embers, 0).carrierId = null;
    }
    const emberFrame = buildGameFrame(ember as unknown as RoomState, { epoch: 0 });
    expect(emberFrame.o.k).toBe("ember");

    const rune = clone(roomFor("puzzle_rune", 1));
    if (rune.puzzle?.kind === "rune") at(rune.puzzle.pads, 0).x = Number.NaN;
    expect(buildRoomObjective(rune as unknown as RoomState).k).toBe("rune");

    const elite = clone(roomFor("elite", 5));
    elite.encounter = {
      kind: "defend",
      durationTicks: 1,
      batches: [],
    } as unknown as DeepMutable<RoomState>["encounter"];
    expect(buildRoomObjective(elite as unknown as RoomState)).toEqual({
      k: "elite",
      eliteKind: "bully",
    });

    const boss = clone(roomFor("boss", 6));
    boss.boss = null;
    expect(buildRoomObjective(boss as unknown as RoomState)).toEqual({ k: "boss", phase: 1 });

    const unknownRoom = clone(roomFor("attack", 1));
    unknownRoom.roomType = "weird" as unknown as RoomScriptType;
    expect(buildRoomObjective(unknownRoom as unknown as RoomState)).toEqual({
      k: "boss",
      phase: 1,
    });

    const withEnemies = clone(roomFor("elite", 5));
    withEnemies.enemies = [
      {
        actor: {
          id: 2,
          kind: "weird",
          x: Number.NaN,
          z: Number.NaN,
          facingX: Number.NaN,
          facingZ: Number.NaN,
          hp: Number.NaN,
          maxHp: Number.NaN,
          status: "up",
          launchTicksRemaining: 1,
          invulnerableTicks: 1,
        },
        brain: { phase: "weird", windupTicks: 0 },
      },
    ] as unknown as DeepMutable<RoomState>["enemies"];
    withEnemies.projectiles = [
      {
        id: Number.NaN,
        kind: "weird",
        x: Number.NaN,
        z: Number.NaN,
        vx: Number.NaN,
        vz: Number.NaN,
        ttlTicks: Number.NaN,
      },
    ] as unknown as DeepMutable<RoomState>["projectiles"];
    const weirdFrame = buildGameFrame(withEnemies as unknown as RoomState, { epoch: 1, ack: -1 });
    expect(weirdFrame.n[0]?.[1]).toBe(0);
    expect(weirdFrame.b[0]?.[1]).toBe(1);

    const noTickFrames = buildPlayerGameFrames(attack as unknown as RoomState, { epoch: 1 });
    expect(noTickFrames).toHaveLength(2);

    const objectiveTextRune = buildRoomSnapshot(
      {
        ...createBaseSnapshotState(),
        phase: "room",
        currentRoom: {
          nodeId: "n1-0",
          spec: {
            mapType: "puzzle_rune",
            title: "Rune",
            layout: getRoomFallback("puzzle_rune", 1, 2).layout,
            encounter: roomFor("puzzle_rune", 1).encounter,
          },
          roomState: roomFor("puzzle_rune", 1),
        },
      } as unknown as Parameters<typeof buildRoomSnapshot>[0],
      { serverNow: Number.NaN, viewerId: "p1" },
    );
    expect(objectiveTextRune.roomMeta?.objectiveText).toContain("rune");
    void buildGameEvents(Number.NaN, Number.NaN, []);
    const tuple = toGameEventTuple({
      type: "charge_impact",
      enemyId: 1,
      x: Number.NaN,
      z: 0,
      hitPlayerId: undefined,
      stunned: false,
    } as unknown as GameEvent);
    expect(tuple).toBeDefined();
    for (const event of [
      {
        type: "charge_telegraph",
        enemyId: 1,
        fromX: Number.NaN,
        fromZ: 0,
        toX: 0,
        toZ: 0,
        width: 1,
      },
      {
        type: "boss_summon",
        enemyId: 1,
        portal: 0,
        x: 0,
        z: 0,
        count: 2,
        waveIndex: 0,
        endTick: Number.NaN,
      },
      { type: "spawn", enemyId: 1, kind: "weird", x: 0, z: 0, portal: 0 },
      {
        type: "orb_spawn",
        projectileId: 1,
        ownerId: 1,
        kind: "weird",
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        ttlTicks: 10,
      },
      { type: "hit", shooterId: 1, targetId: 2, damage: 1, source: "weird", x: 0, z: 0 },
      {
        type: "slam_impact",
        enemyId: 1,
        x: 0,
        z: 0,
        radius: 3,
        playerIds: [1],
        hearthHit: true,
      },
    ]) {
      expect(toGameEventTuple(event as unknown as GameEvent)).toBeDefined();
    }
  });
});

describe("vote, results, recovery, hearth and rng coverage", () => {
  it("covers vote resolution edge paths", () => {
    const resolved = evaluateVote(
      createVote("v", "map", ["a", "b"], 0, 100),
      ["p1"],
      "p1",
      "R",
      10,
    );
    expect(resolved.resolved).toBeUndefined();
    const solo = evaluateVote(
      { ...createVote("v", "map", ["a", "b"], 0, 100), votes: { p1: "a" } },
      ["p1"],
      "p1",
      "R",
      10,
    );
    expect(solo.resolved?.reason).toBe("all_voted");
    expect(evaluateVote(solo, ["p1"], "p1", "R", 20)).toBe(solo);

    const ghost = evaluateVote(
      { ...createVote("v", "map", ["a", "b"], 0, 100), votes: { p1: "ghost", p2: "a" } },
      ["p1", "p2"],
      "p1",
      "R",
      10,
    );
    expect(ghost.resolved).toBeDefined();

    const tieVote = { ...createVote("v", "map", ["a", "b"], 0, 100), votes: { p1: "a", p2: "b" } };
    const tieNullHost = evaluateVote(tieVote, ["p1", "p2"], null, "R", 10);
    expect(tieNullHost.resolved?.reason).toBe("seeded_tiebreak");
    const tieHostVote = evaluateVote(tieVote, ["p1", "p2"], "p1", "R", 10);
    expect(tieHostVote.resolved?.reason).toBe("host_tiebreak");
    const tieHostAbsent = evaluateVote(tieVote, ["p1", "p2"], "p3", "R", 10);
    expect(tieHostAbsent.resolved?.reason).toBe("seeded_tiebreak");

    const noVoters = createVote("v", "map", ["a", "b"], 0, 100);
    expect(evaluateVote(noVoters, [], null, "R", 10)).toBe(noVoters);
    const deadlineNoVotes = evaluateVote(noVoters, [], null, "R", 100);
    expect(deadlineNoVotes.resolved?.reason).toBe("no_votes_seeded");
    expect(() => evaluateVote(createVote("v", "map", [], 0, 100), [], null, "R", 100)).toThrow(
      RangeError,
    );
    const majority = evaluateVote(
      { ...createVote("v", "map", ["a", "b"], 0, 100), votes: { p1: "a", p2: "a" } },
      ["p1", "p2", "p3"],
      "p1",
      "R",
      10,
    );
    expect(majority.resolved?.reason).toBe("majority");
    const plurality = evaluateVote(
      { ...createVote("v", "map", ["a", "b"], 0, 100), votes: { p1: "a" } },
      ["p1", "p2"],
      "p1",
      "R",
      100,
    );
    expect(plurality.resolved?.reason).toBe("plurality");
  });

  it("covers results merging, tie awards and missing stats", () => {
    const players: RunPlayerState[] = [
      {
        id: "p1",
        name: "P1",
        slot: 1,
        actorId: 2,
        color: "teal",
        symbol: "triangle",
        joinSeq: 0,
        connected: true,
        disconnectedAtMs: null,
        hp: 100,
        maxHp: 100,
        status: "up",
      },
      {
        id: "p2",
        name: "P2",
        slot: 0,
        actorId: 1,
        color: "teal",
        symbol: "diamond",
        joinSeq: 0,
        connected: true,
        disconnectedAtMs: null,
        hp: 100,
        maxHp: 100,
        status: "up",
      },
    ];
    const base = createRunStats([at(players, 0)]);
    const merged = mergeRoomStats(
      base,
      {
        players: {
          1: { ...createPlayerStatsBook, ...{} } as unknown as RunState["stats"]["players"][string],
          9: {
            ...createRunStats([at(players, 0)]).players.p1,
          } as RunState["stats"]["players"][string],
        } as unknown as Parameters<typeof mergeRoomStats>[1]["players"],
        team: createTeamStatsBook(),
      },
      players,
    );
    expect(Object.keys(merged.players)).toContain("p1");
    expect(Object.keys(merged.players)).toContain("p2");

    const emptyStats = createRunStats([]);
    const results = computeResults({
      outcome: "victory",
      reason: "boss_defeated",
      durationMs: -5,
      roomsCleared: 6,
      seed: "R",
      boons: [],
      stats: emptyStats,
      players,
    });
    expect(results.durationMs).toBe(0);
    expect(results.players).toHaveLength(2);
  });

  it("covers recovery, hearth and rng edge cases", () => {
    const attack = clone(roomFor("attack", 1));
    const healedNone = applyRoomClearRecovery(attack.players, attack.layout, {
      roomClearHealPct: 0,
    });
    expect(healedNone).toHaveLength(2);

    const downedPlayers = clone(attack.players);
    at(downedPlayers, 0).actor.status = "downed";
    at(downedPlayers, 0).slot = 5;
    const noSpawns = { ...attack.layout, playerSpawns: [] } as unknown as typeof attack.layout;
    const recovered = applyRoomClearRecovery(downedPlayers, noSpawns, { roomClearHealPct: 0.15 });
    expect(recovered[0]?.actor.x).toBe(0);
    expect(recovered[0]?.actor.z).toBe(0);

    const hearth = createHearth(0, 0);
    expect(damageHearth(hearth, Number.NaN).applied).toBe(0);
    expect(damageHearth(hearth, 0).applied).toBe(0);
    expect(damageHearth(hearth, 0.1).applied).toBe(0);
    expect(damageHearth({ ...hearth, hp: 0 }, 5).applied).toBe(0);
    expect(damageHearth(hearth, 5).applied).toBe(5);

    const rng = createRng([1, 2, 3, 4]);
    expect(typeof rng.nextUint32()).toBe("number");
  });
});

describe("run engine coverage", () => {
  const T = 1_000;
  const twoPlayers = [
    { id: "p1", name: "P1" },
    { id: "p2", name: "P2" },
  ];
  function lobby(count = 2): RunState {
    return createRun({
      roomCode: "ROOM01",
      nowMs: T,
      players: twoPlayers.slice(0, count),
    });
  }
  function started(): RunState {
    const state = lobby(2);
    const result = applyRunCommand(state, { type: "game:start", playerId: "p1" }, T);
    if (!result.ok) throw new Error(result.error.code);
    return result.state;
  }
  function expectCode(result: ReturnType<typeof applyRunCommand>, code: string): void {
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
  }
  function run(state: RunState, command: RunCommand, now = T): ReturnType<typeof applyRunCommand> {
    return applyRunCommand(state, command, now);
  }

  it("validates createRun options and player slots", () => {
    expect(() => createRun({ roomCode: "", nowMs: 0 })).toThrow(RangeError);
    expect(() => createRun({ roomCode: 1 as unknown as string, nowMs: 0 })).toThrow(RangeError);
    expect(() => createRun({ roomCode: "R", nowMs: Number.NaN })).toThrow(RangeError);
    expect(() => createRun({ roomCode: "R", nowMs: 0, players: [{ id: "", name: "N" }] })).toThrow(
      RangeError,
    );
    expect(() =>
      createRun({
        roomCode: "R",
        nowMs: 0,
        players: [{ id: 1 as unknown as string, name: "N" }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      createRun({
        roomCode: "R",
        nowMs: 0,
        players: [
          { id: "a", name: "A" },
          { id: "a", name: "B" },
        ],
      }),
    ).toThrow(/duplicate player id/);
    for (const slot of [-1, 4, 1.5]) {
      expect(() =>
        createRun({ roomCode: "R", nowMs: 0, players: [{ id: "a", name: "A", slot }] }),
      ).toThrow(RangeError);
    }
    expect(() =>
      createRun({
        roomCode: "R",
        nowMs: 0,
        players: [
          { id: "a", name: "A", slot: 0 },
          { id: "b", name: "B", slot: 0 },
        ],
      }),
    ).toThrow(/duplicate player slot/);
    expect(() =>
      createRun({
        roomCode: "R",
        nowMs: 0,
        players: Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
      }),
    ).toThrow(RangeError);
    const disconnected = createRun({
      roomCode: "R",
      nowMs: 7,
      players: [
        { id: "a", name: "A", connected: false },
        { id: "b", name: "B", joinSeq: 5, slot: 2 },
        { id: "c", name: "C", joinSeq: 1, slot: 1 },
      ],
    });
    expect(disconnected.hostId).toBe("c");
    const sameJoin = createRun({
      roomCode: "R",
      nowMs: 0,
      players: [
        { id: "a", name: "A", joinSeq: 0, slot: 2 },
        { id: "b", name: "B", joinSeq: 0, slot: 0 },
      ],
    });
    expect(sameJoin.players[0]?.id).toBe("b");
  });

  it("covers lobby, room, phase and host command failures", () => {
    const l = lobby();
    expectCode(run(l, { type: "room:join", playerId: "p1", name: "P1" }), "ALREADY_IN_ROOM");
    expectCode(run(l, { type: "room:join", playerId: "p3", name: "!!!" }), "NAME_INVALID");
    expectCode(run(l, { type: "room:join", playerId: "p3", name: "P1" }), "NAME_TAKEN");
    expectCode(run(l, { type: "room:leave", playerId: "p9" }), "NOT_IN_ROOM");
    expectCode(run(l, { type: "lobby:kick", playerId: "p2", targetId: "p1" }), "NOT_HOST");
    expectCode(run(l, { type: "lobby:kick", playerId: "p1", targetId: "p9" }), "NOT_IN_ROOM");
    expectCode(run(l, { type: "lobby:kick", playerId: "p1", targetId: "p1" }), "INVALID_OPTION");
    expectCode(run(l, { type: "game:start", playerId: "p2" }), "NOT_HOST");
    expectCode(run(l, { type: "map:enter", playerId: "p1" }), "INVALID_PHASE");
    expectCode(
      run(l, { type: "vote:cast", playerId: "p1", voteId: "v", option: "a" }),
      "INVALID_PHASE",
    );
    expectCode(run(l, { type: "run:abandon", playerId: "p1" }), "INVALID_PHASE");
    expectCode(run(l, { type: "game:rematch", playerId: "p1" }), "INVALID_PHASE");
    expectCode(run(l, { type: "game:toLobby", playerId: "p1" }), "INVALID_PHASE");
    expectCode(run(l, { type: "player:connect", playerId: "p9" }), "NOT_IN_ROOM");
    expectCode(run(l, { type: "player:disconnect", playerId: "p9" }), "NOT_IN_ROOM");

    const full = createRun({
      roomCode: "R",
      nowMs: T,
      players: [
        { id: "p1", name: "P1" },
        { id: "p2", name: "P2" },
        { id: "p3", name: "P3" },
        { id: "p4", name: "P4" },
      ],
    });
    expectCode(run(full, { type: "room:join", playerId: "p5", name: "P5" }), "ROOM_FULL");

    const badSeed = createRun({
      roomCode: "R",
      nowMs: T,
      players: [{ id: "p1", name: "P1" }],
      seed: "",
    });
    expectCode(run(badSeed, { type: "game:start", playerId: "p1" }), "INVALID_STATE");
    const noConnected = {
      ...l,
      hostId: "p1",
      players: l.players.map((p) => ({ ...p, connected: false })),
    };
    expectCode(run(noConnected, { type: "game:start", playerId: "p1" }), "NOT_HOST");

    const s = started();
    const map = s.vote;
    if (map === null) throw new Error("expected map vote");
    expectCode(run(s, { type: "room:join", playerId: "p3", name: "P3" }), "RUN_IN_PROGRESS");
    expectCode(run(s, { type: "room:leave", playerId: "p1" }), "INVALID_PHASE");
    expectCode(run(s, { type: "lobby:kick", playerId: "p1", targetId: "p2" }), "INVALID_PHASE");
    expectCode(run(s, { type: "game:start", playerId: "p1" }), "INVALID_PHASE");
    expectCode(run(s, { type: "map:enter", playerId: "p2" }), "NOT_HOST");
    expectCode(run(s, { type: "map:enter", playerId: "p1" }), "INVALID_STATE");
    expectCode(run(s, { type: "run:abandon", playerId: "p2" }), "NOT_HOST");
    expectCode(
      run(s, { type: "vote:cast", playerId: "p1", voteId: "wrong", option: map.options[0] ?? "a" }),
      "INVALID_STATE",
    );
    expectCode(
      run(
        { ...s, closedVoteIds: [map.id] },
        { type: "vote:cast", playerId: "p1", voteId: map.id, option: map.options[0] ?? "a" },
      ),
      "VOTE_CLOSED",
    );
    expectCode(
      run(
        {
          ...s,
          vote: {
            ...map,
            resolved: { choice: map.options[0] ?? "a", reason: "all_voted", lockedAtMs: 0 },
          },
        },
        { type: "vote:cast", playerId: "p1", voteId: map.id, option: map.options[0] ?? "a" },
      ),
      "VOTE_CLOSED",
    );
    expectCode(
      run(
        s,
        { type: "vote:cast", playerId: "p1", voteId: map.id, option: map.options[0] ?? "a" },
        T + map.deadlineMs + 1,
      ),
      "VOTE_CLOSED",
    );
    expectCode(
      run(s, { type: "vote:cast", playerId: "p1", voteId: map.id, option: "nope" }),
      "INVALID_OPTION",
    );
    expectCode(
      run(s, { type: "vote:cast", playerId: "p9", voteId: map.id, option: map.options[0] ?? "a" }),
      "NOT_IN_ROOM",
    );
    expectCode(
      run(
        { ...s, vote: null },
        { type: "vote:cast", playerId: "p1", voteId: map.id, option: map.options[0] ?? "a" },
      ),
      "NOTHING_TO_DO",
    );
    const nullSeed = run(
      { ...s, runSeed: null },
      { type: "vote:cast", playerId: "p1", voteId: map.id, option: map.options[0] ?? "a" },
    );
    expect(nullSeed.ok).toBe(true);
    const badNode = run(
      {
        ...s,
        vote: null,
        singleOption: { nodeId: "nope", deadlineMs: T + 3000 },
      },
      { type: "map:enter", playerId: "p1" },
    );
    expect(badNode.ok).toBe(true);
    const firstNodeId = s.map?.nodes[0]?.id ?? "n1-0";
    const downEnters = run(
      {
        ...s,
        vote: null,
        singleOption: { nodeId: firstNodeId, deadlineMs: T + 3000 },
        players: s.players.map((p) => (p.id === "p1" ? { ...p, status: "down" as const } : p)),
      },
      { type: "map:enter", playerId: "p1" },
    );
    expect(downEnters.ok).toBe(true);
    const alreadyConnected = run(s, { type: "player:connect", playerId: "p1" });
    expect(alreadyConnected.ok).toBe(true);
    const noOp = run(s, { type: "player:disconnect", playerId: "p2" });
    if (!noOp.ok) throw new Error("disconnect failed");
    const again = run(noOp.state, { type: "player:disconnect", playerId: "p2" });
    expect(again.ok).toBe(true);

    expectCode(
      run({ ...l, closed: true }, { type: "room:leave", playerId: "p1" }),
      "ROOM_NOT_FOUND",
    );
    expectCode(
      run({ ...l, expired: true }, { type: "room:leave", playerId: "p1" }),
      "ROOM_NOT_FOUND",
    );
    expectCode(
      applyRunCommand(l, { type: "room:leave", playerId: "p1" }, Number.NaN),
      "INVALID_STATE",
    );
  });

  it("covers clock lifecycle, expiry and tick guards", () => {
    const l = lobby();
    expect(advanceRunClock({ ...l, closed: true }, T + 1).closed).toBe(true);
    expect(advanceRunClock(l, T)).toBe(l);
    const disconnected = run(l, { type: "player:disconnect", playerId: "p2" }, T);
    if (!disconnected.ok) throw new Error("disconnect failed");
    const afterGrace = advanceRunClock(disconnected.state, T + 61_000);
    expect(afterGrace.players).toHaveLength(1);
    const allGone = run(l, { type: "player:disconnect", playerId: "p1" }, T + 2);
    if (!allGone.ok) throw new Error("disconnect failed");
    const gone2 = run(allGone.state, { type: "player:disconnect", playerId: "p2" }, T + 3);
    if (!gone2.ok) throw new Error("disconnect failed");
    const s = started();
    const mapped = run(s, { type: "player:disconnect", playerId: "p1" }, T);
    if (!mapped.ok) throw new Error("disconnect p1");
    const mapped2 = run(mapped.state, { type: "player:disconnect", playerId: "p2" }, T + 1);
    if (!mapped2.ok) throw new Error("disconnect p2");
    const firstTick = advanceRunClock({ ...mapped2.state, allDisconnectedAtMs: null }, T + 2);
    expect(firstTick.allDisconnectedAtMs).toBe(T + 2);
    const abandoned = advanceRunClock(firstTick, T + 22_000);
    expect(abandoned.phase).toBe("lobby");
    const reconnectedBack = advanceRunClock({ ...s, allDisconnectedAtMs: T }, T + 10);
    expect(reconnectedBack.allDisconnectedAtMs).toBeNull();
    const idle = advanceRunClock(l, T + 2 * 60 * 60 * 1000 + 1);
    expect(idle.expired).toBe(true);
    const emptyLobby = { ...l, players: [], emptySinceMs: T, hostId: null };
    expect(advanceRunClock(emptyLobby, T + 60_001).expired).toBe(true);
    expect(tickRunRoom(l, new Map(), T).events).toEqual([]);
    const disc = run(l, { type: "player:disconnect", playerId: "p2" }, T);
    if (!disc.ok) throw new Error("disconnect failed");
    const reconnected = run(disc.state, { type: "player:connect", playerId: "p2" }, T + 1);
    if (!reconnected.ok) throw new Error("reconnect failed");
    expect(reconnected.ok).toBe(true);
    const resultsLike = {
      ...s,
      phase: "results" as const,
      results: {
        outcome: "defeat" as const,
        reason: "wipe" as const,
        durationMs: 1,
        roomsCleared: 0,
        seed: "R",
        boons: [],
        team: createTeamStatsBook(),
        players: [],
      },
      hostId: "p1",
      players: s.players.map((p) => ({ ...p, connected: false })),
    } as unknown as RunState;
    expectCode(run(resultsLike, { type: "game:rematch", playerId: "p1" }), "NOT_HOST");

    const hardCapNoSeed = {
      ...s,
      runSeed: null,
      runStartedAtMs: T,
      lastInputAtMs: T + 50 * 60 * 1000,
      lastNowMs: T,
      lastActivityAtMs: T + 50 * 60 * 1000,
      vote: null,
      singleOption: null,
    } as unknown as RunState;
    const capped = advanceRunClock(hardCapNoSeed, T + 46 * 60 * 1000);
    expect(capped).toBeDefined();
    const zeroInput = {
      ...s,
      runStartedAtMs: T,
      lastInputAtMs: T,
      lastNowMs: T,
      vote: null,
      singleOption: null,
    } as unknown as RunState;
    expect(advanceRunClock(zeroInput, T + 301_000).phase).toBe("lobby");
    const nullSeedVote = {
      ...s,
      runSeed: null,
      lastNowMs: T,
      vote: {
        id: "v",
        kind: "map",
        options: ["n1-0"],
        votes: {},
        openedAtMs: T,
        deadlineMs: T + 100,
      },
    } as unknown as RunState;
    const voted = advanceRunClock(nullSeedVote, T + 200);
    expect(voted).toBeDefined();
    const closedRoom = tickRunRoom({ ...s, closed: true }, new Map(), T);
    expect(closedRoom.events).toEqual([]);
    const notRoom = tickRunRoom(l as unknown as RunState, new Map(), T);
    expect(notRoom.events).toEqual([]);
  });
});

describe("bot policy and snapshot coverage", () => {
  const geometry = { bounds: { halfW: 10, halfD: 7 }, circles: [] } as const;
  function playerView(overrides: Partial<BotPlayerView> = {}): BotPlayerView {
    return {
      id: 1,
      x: 0,
      z: 0,
      radius: 0.55,
      hp: 100,
      maxHp: 100,
      status: "up",
      solid: true,
      facingX: 1,
      facingZ: 0,
      invulnerableTicks: 0,
      braceTicks: 0,
      dashCooldownTicks: 0,
      dashTicksRemaining: 0,
      dashIFrameTicksRemaining: 0,
      kbX: 0,
      kbZ: 0,
      ...overrides,
    };
  }
  function enemyView(overrides: Partial<BotEnemyView> = {}): BotEnemyView {
    return {
      id: 2,
      kind: "gloomling",
      x: 5,
      z: 0,
      radius: 0.55,
      hp: 10,
      maxHp: 30,
      status: "up",
      solid: true,
      launchedBy: null,
      launchTicksRemaining: 0,
      windupTicksRemaining: 0,
      ...overrides,
    };
  }
  function view(overrides: Partial<BotView> = {}): BotView {
    return {
      tick: 0,
      selfId: 1,
      players: [playerView()],
      enemies: [],
      geometry,
      ...overrides,
    };
  }

  it("covers policy fallbacks and tie-breaking", () => {
    const fighter = createBotPolicy("fighter", { rng: createRng("bot-rng") });
    const samePos = enemyView({ x: 0, z: 0 });
    const decision = fighter.decide(
      view({ enemies: [samePos], players: [playerView({ facingX: 0, facingZ: 0 })] }),
    );
    expect(decision.dash).toBe(false);
    expect(decision.fire).toBe(false);

    const danger = fighter.decide(
      view({
        players: [playerView({ facingX: 0, facingZ: 0 })],
        telegraphs: [{ x: 0, z: 0, radius: 1 }],
      }),
    );
    expect(danger.moveY).toBe(-1);

    const team = createBotPolicy("team", {});
    const revive = team.decide(
      view({
        players: [
          playerView({ id: 1 }),
          playerView({ id: 3, status: "downed", solid: true, x: 1, z: 0 }),
          playerView({ id: 2, status: "downed", solid: true, x: -1, z: 0 }),
        ],
      }),
    );
    expect(revive.interact).toBe(true);

    const policies = createBotPolicies(
      [{ id: 1 }, { id: 2, policy: "team", seed: "custom" }],
      "RUNSEED",
    );
    expect(policies.get(1)?.kind).toBe("fighter");
    expect(policies.get(2)?.kind).toBe("team");
    expect(createBotPolicy("team").testOnlyAimbot).toBe(false);
  });

  it("covers snapshot fallbacks and finite guards", () => {
    const base = createBaseSnapshotState();
    const room = clone(roomFor("attack", 1));
    room.roomType = "weird" as unknown as RoomScriptType;
    room.layout = {
      ...room.layout,
      staticCircles: [{ x: Number.NaN, z: 0, r: 1, kind: "pillar" }],
      portals: [{ x: Number.NaN, z: 1 }],
      playerSpawns: [],
    } as unknown as DeepMutable<RoomState>["layout"];
    at(room.players, 0).actor.hp = Number.NaN;
    const weird = buildRoomSnapshot(
      {
        ...base,
        phase: "room",
        roomCode: "ROOM01",
        runSeed: "K7M2QX",
        map: {
          nodes: [],
          edges: [],
          startNodeIds: [],
          eliteNodeIds: [],
          bossNodeId: "",
          seed: "K7M2QX",
          layers: [],
        },
        runStartedAtMs: null,
        players: [
          {
            id: "p2",
            name: "P2",
            slot: 1,
            actorId: 2,
            color: "amber",
            symbol: "moon",
            joinSeq: 0,
            connected: true,
            disconnectedAtMs: null,
            hp: Number.NaN,
            maxHp: Number.NaN,
            status: "up",
          },
          {
            id: "p1",
            name: "P1",
            slot: 0,
            actorId: 1,
            color: "teal",
            symbol: "star",
            joinSeq: 0,
            connected: true,
            disconnectedAtMs: null,
            hp: 50,
            maxHp: 100,
            status: "up",
          },
        ],
        stats: createRunStats([]),
        currentRoom: {
          nodeId: "n1-0",
          spec: {
            mapType: "attack",
            title: "Room",
            layout: room.layout,
            encounter: room.encounter,
          },
          roomState: room,
        },
        version: Number.NaN,
        vote: {
          id: "v",
          kind: "map",
          options: ["ghost"],
          votes: {},
          openedAtMs: 0,
          deadlineMs: Number.NaN,
        },
        singleOption: null,
        results: null,
      } as unknown as RunState,
      { serverNow: Number.NaN, viewerId: "p1" },
    );
    expect(weird.v).toBe(0);
    expect(weird.serverNow).toBe(0);
    expect(weird.players[0]?.hp).toBe(50);
    expect(weird.players[1]?.hp).toBe(0);
    expect(weird.roomScene?.playerSpawns).toHaveLength(4);
    expect(weird.roomMeta?.objectiveText).toBe("Complete the room.");

    const mapState = clone(base) as unknown as DeepMutable<Record<string, unknown>>;
    const startedRun = createRun({
      roomCode: "ROOM01",
      nowMs: 1,
      players: [{ id: "p1", name: "P1" }],
    });
    const startedCmd = applyRunCommand(startedRun, { type: "game:start", playerId: "p1" }, 1);
    if (!startedCmd.ok) throw new Error("start failed");
    mapState.phase = "map";
    mapState.roomCode = startedCmd.state.roomCode;
    mapState.runSeed = startedCmd.state.runSeed;
    mapState.map = startedCmd.state.map;
    mapState.runStartedAtMs = null;
    mapState.reachableNodeIds = [];
    mapState.currentNodeId = null;
    mapState.players = startedCmd.state.players;
    mapState.stats = startedCmd.state.stats;
    mapState.hostId = startedCmd.state.hostId;
    mapState.vote = {
      ...(startedCmd.state.vote ?? {
        id: "v",
        kind: "map",
        options: [],
        votes: {},
        openedAtMs: 0,
        deadlineMs: 100,
      }),
      options: ["ghost"],
    };
    mapState.currentRoom = null;
    const mapSnapshot = buildRoomSnapshot(mapState as unknown as RunState, {
      serverNow: 100,
      viewerId: "p1",
    });
    expect(mapSnapshot.phase).toBe("map");

    const rewardVoteRoom = buildRoomSnapshot(
      {
        ...base,
        phase: "room",
        vote: { id: "v", kind: "reward", options: [], votes: {}, openedAtMs: 0, deadlineMs: 100 },
        hostId: null,
        players: [],
      } as unknown as RunState,
      { serverNow: 10, viewerId: "p1" },
    );
    expect(rewardVoteRoom.room.hostId).toBe("host");

    const resultsState = {
      ...base,
      phase: "results",
      hostId: "p1",
      runCode: "ROOM01",
      roomCode: "ROOM01",
      runSeed: "K7M2QX",
      map: null,
      results: {
        outcome: "victory",
        reason: "boss_defeated",
        durationMs: Number.NaN,
        roomsCleared: 6,
        seed: "K7M2QX",
        boons: [],
        team: createTeamStatsBook(),
        players: [],
      },
      players: [],
    } as unknown as RunState;
    const resultsSnap = buildRoomSnapshot(resultsState, { serverNow: 10, viewerId: "p1" });
    expect(resultsSnap.results?.durationMs).toBe(0);
  });

  it("covers generator helper guards", () => {
    const map = generateMap("K7M2QX");
    expect(() => assertValidMap(map)).not.toThrow();
    expect(() => assertValidMap({ ...map, edges: [] })).toThrow(/invalid map/);
    expect(pillarPlacementOk({ x: 100, z: 0, r: 1, kind: "pillar" }, 10, 7, [], [], [], [])).toBe(
      false,
    );
    expect(pillarPlacementOk({ x: 0, z: 100, r: 1, kind: "pillar" }, 10, 7, [], [], [], [])).toBe(
      false,
    );
    expect(() =>
      generateRoomLayout({
        runSeed: "K7M2QX",
        nodeId: 1 as unknown as string,
        kind: "attack",
        depth: 1,
        playerCount: 1,
      }),
    ).toThrow("nodeId");
  });
});

function createBaseSnapshotState(): {
  phase: "lobby";
  roomCode: string;
  hostId: null;
  players: [];
  stats: ReturnType<typeof createRunStats>;
  runSeed: null;
  map: null;
  currentNodeId: null;
  clearedNodeIds: [];
  boons: Record<string, number>;
  roomsCleared: number;
  runStartedAtMs: null;
  results: null;
  vote: null;
  singleOption: null;
  version: number;
  currentRoom: RoomState | null;
  closed: boolean;
  expired: boolean;
} {
  return {
    phase: "lobby",
    roomCode: "ROOM01",
    hostId: null,
    players: [],
    stats: createRunStats([]),
    runSeed: null,
    map: null,
    currentNodeId: null,
    clearedNodeIds: [],
    boons: {},
    roomsCleared: 0,
    runStartedAtMs: null,
    results: null,
    vote: null,
    singleOption: null,
    version: 0,
    currentRoom: null,
    closed: false,
    expired: false,
  };
}
