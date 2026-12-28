import type { RoomSnapshot } from "@grouperer/protocol";
import {
  decodeFrame,
  decodeSnapshot,
  ENEMY_FSM_CODES,
  ENEMY_KIND_CODES,
  encodeEvents,
  encodeFrame,
  encodeSnapshot,
  GameEventsSchema,
  GameFrameSchema,
  isStaleSnapshot,
  PLAYER_FLAG_BITS,
  PROJECTILE_KIND_CODES,
  RoomSnapshotSchema,
  shouldApplySnapshot,
} from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  EmberPuzzleSpec,
  LayoutSpec,
  PuzzleHarassEncounterSpec,
  RoomEnemyState,
  RoomState,
  RunePuzzleSpec,
  RunState,
  StaticCircle,
} from "../src/index.js";
import {
  advanceRunClock,
  applyRunCommand,
  buildGameEvents,
  buildGameFrame,
  buildPlayerGameFrames,
  buildRoomSnapshot,
  createCombatActor,
  createEnemyBrain,
  createRoomState,
  createRun,
  type GameEvent,
  generateRunRoomSpec,
  objectiveTextForRoom,
  ROOM_CLEARED_TICKS,
  stepRoom,
  tickRunRoom,
  toGameEventTuple,
} from "../src/index.js";

const T0 = 1_000_000;

function layout(
  options: {
    hearth?: { x: number; z: number };
    bossSpawn?: { x: number; z: number };
    circles?: StaticCircle[];
  } = {},
): LayoutSpec {
  return {
    archetype: "open",
    halfW: 13,
    halfD: 9.5,
    staticCircles: [
      ...(options.circles ?? []),
      ...(options.hearth
        ? [{ x: options.hearth.x, z: options.hearth.z, r: 1.1, kind: "hearth" as const }]
        : []),
    ],
    playerSpawns: [
      { x: -4, z: 0 },
      { x: -2, z: 0 },
      { x: 0, z: 0 },
      { x: 2, z: 0 },
    ],
    portals: [{ x: 0, z: -6 }],
    ...(options.hearth ? { hearth: options.hearth } : {}),
    ...(options.bossSpawn ? { bossSpawn: options.bossSpawn } : {}),
  };
}

const runePuzzle: RunePuzzleSpec = {
  kind: "rune",
  obelisk: { x: 0, z: 0 },
  pads: [
    { x: -5, z: 2, glyph: "moon" },
    { x: -2, z: 4, glyph: "leaf" },
    { x: 1, z: -3, glyph: "eye" },
    { x: 4, z: 1, glyph: "key" },
    { x: 6, z: -2, glyph: "star" },
  ],
  sequence: ["moon", "leaf", "eye", "key"],
};

const emberPuzzle: EmberPuzzleSpec = {
  kind: "ember",
  brazier: { x: 0, z: 0 },
  sockets: [
    { id: 0, x: -5, z: 2, glyph: "moon" },
    { id: 1, x: 3, z: 3, glyph: "leaf" },
    { id: 2, x: 4, z: -3, glyph: "eye" },
  ],
  embers: [
    { id: 0, socketId: 0, glyph: "moon" },
    { id: 1, socketId: 1, glyph: "leaf" },
    { id: 2, socketId: 2, glyph: "eye" },
  ],
};

function harass(): PuzzleHarassEncounterSpec {
  return { kind: "puzzle_harass", maxActive: 6, batches: [] };
}

function attackRoom(playerIds: readonly number[] = [1, 2]): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "attack",
    depth: 1,
    layout: layout(),
    encounter: {
      kind: "attack",
      waves: [
        {
          waveIndex: 0,
          batches: [
            {
              portal: 0,
              atTick: 0,
              enemies: { gloomling: 1, skitter: 0, spitter: 0, bulwark: 0 },
            },
          ],
        },
      ],
    },
    players: playerIds.map((id) => ({ id })),
  });
}

function defendRoom(): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "defend",
    depth: 1,
    layout: layout({ hearth: { x: 0, z: 2 } }),
    encounter: { kind: "defend", durationTicks: 900, batches: [] },
    players: [{ id: 1 }],
  });
}

function runeRoom(playerIds: readonly number[] = [1, 2]): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "puzzle_rune",
    depth: 1,
    layout: layout(),
    encounter: harass(),
    puzzle: runePuzzle,
    players: playerIds.map((id) => ({ id })),
  });
}

function emberRoom(playerIds: readonly number[] = [1, 2, 3]): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "puzzle_ember",
    depth: 1,
    layout: layout(),
    encounter: harass(),
    puzzle: emberPuzzle,
    players: playerIds.map((id) => ({ id })),
  });
}

function eliteRoom(kind: "bully" | "roller" = "bully"): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n5-0",
    roomType: "elite",
    depth: 5,
    layout: layout({ bossSpawn: { x: 0, z: -6 } }),
    encounter: { kind: "elite", eliteKind: kind },
    players: [{ id: 1 }],
  });
}

function bossRoom(): RoomState {
  return createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n6-0",
    roomType: "boss",
    depth: 6,
    layout: layout({ bossSpawn: { x: 0, z: -7 } }),
    encounter: { kind: "boss", bossKind: "long_night" },
    players: [{ id: 1 }],
  });
}

function emberRoomWithCarrier(): RoomState {
  const base = emberRoom([1, 2, 3]);
  if (base.puzzle?.kind !== "ember") throw new Error("ember puzzle missing");
  return {
    ...base,
    reviveProgress: { 1: 7, 2: 3 },
    puzzle: {
      ...base.puzzle,
      embers: base.puzzle.embers.map((ember, index) =>
        index === 0 ? { ...ember, carrierId: 1 } : ember,
      ),
    },
    players: base.players.map((player) => {
      if (player.id === 1) {
        return {
          ...player,
          actor: {
            ...player.actor,
            x: 1.234,
            z: -2.345,
            facingX: 0.123,
            facingZ: -0.987,
            braceTicks: 8,
            invulnerableTicks: 3,
          },
          sim: { ...player.sim, dashTicksRemaining: 2, dashCooldownTicks: 5 },
          reviveAnchor: { targetId: 2, x: 0, z: 0 },
          rechannelLock: 2,
          bleedoutTicks: 100,
        };
      }
      if (player.id === 2) {
        return {
          ...player,
          actor: { ...player.actor, status: "downed" as const, hp: 0, braceTicks: 0 },
          bleedoutTicks: 321,
        };
      }
      return {
        ...player,
        actor: { ...player.actor, status: "out" as const, hp: 0, solid: false, braceTicks: 0 },
      };
    }),
  };
}

function worstRoom(base: RoomState): RoomState {
  const enemies: RoomEnemyState[] = Array.from({ length: 40 }, (_, index) => {
    const kinds = ["gloomling", "skitter", "spitter", "bulwark"] as const;
    const kind = kinds[index % kinds.length] ?? "gloomling";
    const id = 100 + index;
    return {
      actor: createCombatActor({
        id,
        kind,
        x: -13.99 + (index % 5) * 0.13,
        z: -9.99 + (index % 7) * 0.11,
        facingX: -0.99,
        facingZ: 0.99,
        hp: 3200,
        maxHp: 3200,
      }),
      brain: createEnemyBrain(id, { phase: "windup", windupTicks: 999 }),
    };
  });
  const projectiles = Array.from({ length: 64 }, (_, index) => ({
    id: index + 1,
    ownerId: 100,
    kind: (index % 3 === 0 ? "spitter" : index % 3 === 1 ? "roller" : "boss") as
      | "spitter"
      | "roller"
      | "boss",
    x: -13.99,
    z: -9.99,
    vx: -19.99,
    vz: 19.99,
    radius: 0.25,
    damage: 12,
    ttlTicks: 999,
  }));
  return {
    ...base,
    phase: "active",
    tick: 99_999,
    activeTick: 99_999,
    players: base.players.map((player) => ({
      ...player,
      actor: {
        ...player.actor,
        x: -13.99 + player.id,
        z: -9.99,
        facingX: -0.99,
        facingZ: 0.99,
        hp: 1000,
        maxHp: 1000,
        status: "out",
        solid: false,
      },
      sim: { ...player.sim, dashCooldownTicks: 99 },
      bleedoutTicks: 499,
    })),
    enemies,
    projectiles,
  };
}

function frame(room: RoomState, options?: { epoch?: number; ack?: number; tick?: number }) {
  return buildGameFrame(room, {
    epoch: options?.epoch ?? 1,
    ...(options?.ack !== undefined ? { ack: options.ack } : {}),
    ...(options?.tick !== undefined ? { tick: options.tick } : {}),
  });
}

function sampleEvents(): GameEvent[] {
  return [
    { type: "bonk", playerId: 1, otherId: 2, x: 1.234, z: -2.345 },
    { type: "wall_bonk", playerId: 1 },
    {
      type: "shove",
      playerId: 1,
      enemyId: 100,
      damage: 10,
      speed: 4.4,
      launched: true,
      x: 1,
      z: 2,
    },
    { type: "launch", playerId: 1, enemyId: 100, speed: 5.55 },
    { type: "pinball_hit", launchedBy: 1, attackerId: 100, victimId: 101, damage: 8, x: 1, z: 2 },
    {
      type: "beam",
      shooterId: 1,
      beamIndex: 0,
      fromX: 0,
      fromZ: 0,
      toX: 10,
      toZ: 0,
      hits: [{ enemyId: 100, x: 3, z: 0 }],
      allyHits: [],
      blocked: false,
    },
    { type: "hit", shooterId: 1, targetId: 100, damage: 14, source: "beam", x: 3, z: 0 },
    { type: "melee_hit", enemyId: 100, targetId: 1, damage: 8, x: 1, z: 2, doorstopBlocked: 2 },
    { type: "slam_telegraph", enemyId: 100, x: 1.234, z: -4.567, radius: 3.2, endTick: 16 },
    {
      type: "slam_impact",
      enemyId: 100,
      x: 1,
      z: 2,
      radius: 3.2,
      playerIds: [1],
      hearthHit: false,
    },
    { type: "charge_telegraph", enemyId: 100, fromX: 0, fromZ: 0, toX: 0, toZ: 14, width: 2.2 },
    { type: "charge_impact", enemyId: 100, x: 0, z: 14, hitPlayerId: 1, stunned: false },
    { type: "charge_stun", enemyId: 100, x: 0, z: 4, durationTicks: 24 },
    { type: "roller_ring", enemyId: 100, x: 0, z: 0, orbCount: 8 },
    { type: "boss_stomp_telegraph", enemyId: 100, x: 0, z: 5, radius: 3.8, endTick: 20 },
    { type: "boss_stomp_impact", enemyId: 100, x: 0, z: 5, radius: 3.8, playerIds: [1] },
    { type: "boss_volley", enemyId: 100, x: 0, z: 0, orbCount: 6, targetX: 5, targetZ: 0 },
    {
      type: "boss_shockwave_telegraph",
      enemyId: 100,
      x: 0,
      z: 0,
      startRadius: 2.5,
      endRadius: 8.5,
      endTick: 16,
    },
    { type: "boss_shockwave_tick", enemyId: 100, x: 0, z: 0, radius: 3.1, playerIds: [1] },
    {
      type: "boss_summon",
      enemyId: 100,
      portal: 0,
      x: 0,
      z: -6,
      count: 4,
      waveIndex: 0,
      endTick: 24,
    },
    { type: "boss_phase", enemyId: 100, phase: 2, x: 0, z: 0 },
    { type: "boss_death", enemyId: 100, x: 0, z: 0 },
    {
      type: "hearth_damage",
      amount: 6,
      hp: 174,
      x: 0,
      z: 2,
      source: "gloomling",
    },
    {
      type: "orb_spawn",
      projectileId: 1,
      ownerId: 100,
      kind: "roller",
      x: 0,
      z: 0,
      vx: 6.5,
      vz: 0,
      ttlTicks: 80,
    },
    { type: "orb_hit_player", projectileId: 1, ownerId: 100, targetId: 1, damage: 12, x: 1, z: 2 },
    { type: "orb_blocked", projectileId: 1, ownerId: 100, targetId: 1, x: 1, z: 2 },
    { type: "orb_hit_hearth", projectileId: 1, ownerId: 100, damage: 12, x: 0, z: 2 },
    { type: "orb_hit_world", projectileId: 1, ownerId: 100, x: 1, z: 2 },
    { type: "spawn_telegraph", portal: 0, x: 0, z: -6, endTick: 24, count: 2 },
    { type: "spawn", enemyId: 100, kind: "gloomling", x: 0, z: -6, portal: 0 },
    { type: "wave_start", waveIndex: 1, wavesTotal: 2 },
    { type: "dash", playerId: 1, x: 1, z: 2, dirX: 1, dirZ: 0 },
    { type: "downed", playerId: 1, x: 1, z: 2 },
    { type: "out", playerId: 1, x: 1, z: 2 },
    { type: "room_clear", roomType: "attack", tick: 40 },
    { type: "room_failed", reason: "wipe", tick: 40 },
    { type: "rune_pad_complete", padIndex: 0, glyph: "moon" },
    { type: "rune_error", padIndex: 1, glyph: "leaf" },
    { type: "rune_solved", padsLit: 4 },
    { type: "ember_pickup", emberId: 0, playerId: 1, x: 1, z: 2 },
    { type: "ember_drop", emberId: 0, playerId: 1, x: 1, z: 2, dirX: 0, dirZ: 1 },
    { type: "ember_roll", emberId: 0, x: 1, z: 2, dirX: 0, dirZ: 1, distance: 2.5 },
    { type: "ember_deposit", emberId: 0, socketId: 0, playerId: 1, x: 1, z: 2 },
    { type: "ember_wrong_socket", emberId: 0, socketId: 1, playerId: 1, x: 1, z: 2 },
    { type: "revive_complete", reviverId: 1, targetId: 2, x: 1, z: 2 },
    { type: "kill", killerId: 1, enemyId: 100, x: 1, z: 2 },
  ];
}

describe("compact game frame builder", () => {
  it("builds objective state for every room type and validates against the schema", () => {
    const attack = attackRoom();
    const attackFrame = frame(attack);
    expect(attackFrame.o).toEqual({
      k: "attack",
      wave: 1,
      wavesTotal: 1,
      alive: 0,
      pending: 1,
    });
    expect(GameFrameSchema.safeParse(attackFrame).success).toBe(true);
    const beat = frame({ ...attack, waveBeatRemaining: 12 });
    expect(beat.o).toEqual({
      k: "attack",
      wave: 1,
      wavesTotal: 1,
      alive: 0,
      pending: 1,
      nextWaveTicks: 12,
    });

    const defend = frame(defendRoom());
    expect(defend.o).toEqual({
      k: "defend",
      timerTicks: 900,
      hearth: [0, 2, 180, 180],
    });
    expect(GameFrameSchema.safeParse(defend).success).toBe(true);

    const rune = frame(runeRoom());
    expect(rune.o).toMatchObject({
      k: "rune",
      seq: ["moon", "leaf", "eye", "key"],
      activeIndex: 0,
    });
    if (rune.o.k === "rune") {
      expect(rune.o.pads).toHaveLength(5);
      expect(rune.o.pads[0]?.[2]).toBe("moon");
    }
    expect(GameFrameSchema.safeParse(rune).success).toBe(true);

    const ember = frame(emberRoom());
    expect(ember.o).toMatchObject({ k: "ember" });
    if (ember.o.k === "ember") {
      expect(ember.o.sockets).toHaveLength(3);
      expect(ember.o.embers).toHaveLength(3);
      expect(ember.o.sockets[0]?.[0]).toBe(0);
      expect(ember.o.embers[0]?.[3]).toBe(-1);
    }
    expect(GameFrameSchema.safeParse(ember).success).toBe(true);

    const elite = frame(eliteRoom());
    expect(elite.o).toEqual({ k: "elite", eliteKind: "bully" });
    expect(GameFrameSchema.safeParse(elite).success).toBe(true);

    const boss = frame(bossRoom());
    expect(boss.o).toEqual({ k: "boss", phase: 1 });
    expect(GameFrameSchema.safeParse(boss).success).toBe(true);

    expect([
      objectiveTextForRoom(attack),
      objectiveTextForRoom(defendRoom()),
      objectiveTextForRoom(runeRoom()),
      objectiveTextForRoom(emberRoom()),
      objectiveTextForRoom(eliteRoom()),
      objectiveTextForRoom(bossRoom()),
    ]).toEqual([
      "Clear the room.",
      "Defend the Hearth.",
      "Complete the rune sequence.",
      "Deliver the embers to their sockets.",
      "Defeat the elite.",
      "Defeat The Long Night.",
    ]);
  });

  it("encodes player statuses, flags, and clocks", () => {
    const room = emberRoomWithCarrier();
    const built = frame(room, { epoch: 4, ack: 7 });
    expect(GameFrameSchema.safeParse(built).success).toBe(true);
    const p1 = built.p[0];
    const p2 = built.p[1];
    const p3 = built.p[2];
    expect(p1?.slice(0, 5)).toEqual([1, 1.23, -2.35, 0.12, -0.99]);
    expect(p1?.[7]).toBe(0);
    expect(p1?.[8]).toBe(
      PLAYER_FLAG_BITS.braced |
        PLAYER_FLAG_BITS.dashing |
        PLAYER_FLAG_BITS.invulnerable |
        PLAYER_FLAG_BITS.carryingEmber |
        PLAYER_FLAG_BITS.channeling |
        PLAYER_FLAG_BITS.rechannelLock,
    );
    expect(p1?.[8]).toBe(63);
    expect(p1?.[9]).toBe(5);
    expect(p1?.[10]).toBe(7);
    expect(p1?.[11]).toBe(100);
    expect(p2?.[7]).toBe(1);
    expect(p2?.[8]).toBe(0);
    expect(p2?.[10]).toBe(3);
    expect(p2?.[11]).toBe(321);
    expect(p3?.[7]).toBe(2);
    expect(p3?.[8]).toBe(PLAYER_FLAG_BITS.out);
  });

  it("encodes enemy kinds/FSM codes/windups/flags and sorted projectiles", () => {
    const base = attackRoom([1]);
    const enemies: RoomEnemyState[] = [
      {
        actor: createCombatActor({
          id: 100,
          kind: "gloomling",
          x: 1.234,
          z: -2.345,
          facingX: -0.5,
          facingZ: 0.25,
          hp: 10,
          maxHp: 30,
          launchedBy: 1,
          launchTicksRemaining: 5,
          invulnerableTicks: 2,
        }),
        brain: createEnemyBrain(100, { phase: "windup", windupTicks: 4 }),
      },
      {
        actor: createCombatActor({ id: 101, kind: "spitter", x: 0, z: 0 }),
        brain: createEnemyBrain(101, { phase: "approach" }),
      },
    ];
    const room: RoomState = {
      ...base,
      enemies,
      projectiles: [
        {
          id: 5,
          ownerId: 100,
          kind: "spitter",
          x: 1.234,
          z: -2.345,
          vx: 6.5,
          vz: -1,
          radius: 0.22,
          damage: 12,
          ttlTicks: 48,
        },
        {
          id: 2,
          ownerId: 100,
          kind: "boss",
          x: 0,
          z: 0,
          vx: -1.234,
          vz: 2.345,
          radius: 0.25,
          damage: 12,
          ttlTicks: 80,
        },
        {
          id: 9,
          ownerId: 100,
          kind: "roller",
          x: 0,
          z: 0,
          vx: 0,
          vz: 6.5,
          radius: 0.22,
          damage: 11,
          ttlTicks: 80,
        },
      ],
    };
    const built = frame(room);
    expect(GameFrameSchema.safeParse(built).success).toBe(true);
    expect(built.n[0]).toEqual([
      100,
      ENEMY_KIND_CODES.gloomling,
      1.23,
      -2.35,
      -0.5,
      0.25,
      10,
      30,
      ENEMY_FSM_CODES.windup,
      4,
      3,
    ]);
    expect(built.n[1]?.[1]).toBe(ENEMY_KIND_CODES.spitter);
    expect(built.n[1]?.[8]).toBe(ENEMY_FSM_CODES.approach);
    expect(built.b.map((tuple) => tuple[0])).toEqual([2, 5, 9]);
    expect(built.b.map((tuple) => tuple[1])).toEqual([
      PROJECTILE_KIND_CODES.boss,
      PROJECTILE_KIND_CODES.spitter,
      PROJECTILE_KIND_CODES.roller,
    ]);
    expect(built.b[0]).toEqual([2, 3, 0, 0, -1.23, 2.35, 80]);
  });

  it("maps elite and boss FSM states, stun, windups, and boss phase", () => {
    let bully: RoomState = eliteRoom("bully");
    const bullyElite = bully.elite;
    if (bullyElite?.kind !== "bully") throw new Error("expected bully");
    bully = {
      ...bully,
      elite: { ...bullyElite, phase: "slam_windup", windupTicksRemaining: 7 },
    };
    let built = frame(bully);
    expect(GameFrameSchema.safeParse(built).success).toBe(true);
    expect(built.n[0]).toEqual([
      100,
      ENEMY_KIND_CODES.big_bully,
      0,
      -6,
      0,
      1,
      520,
      520,
      ENEMY_FSM_CODES.slam_windup,
      7,
      0,
    ]);

    const stunned: RoomState = {
      ...bully,
      elite: { ...bullyElite, phase: "stunned", windupTicksRemaining: 0 },
      enemies: bully.enemies.map((enemy) => ({
        ...enemy,
        actor: { ...enemy.actor, damageTakenMult: 1.5 },
      })),
    };
    built = frame(stunned);
    expect(built.n[0]?.[8]).toBe(ENEMY_FSM_CODES.stunned);
    expect(built.n[0]?.[10]).toBe(4);

    let roller: RoomState = eliteRoom("roller");
    if (roller.elite?.kind !== "roller") throw new Error("expected roller");
    roller = { ...roller, elite: { ...roller.elite, stopTicksRemaining: 5 } };
    built = frame(roller);
    expect(built.n[0]?.[1]).toBe(ENEMY_KIND_CODES.big_roller);
    expect(built.n[0]?.[8]).toBe(ENEMY_FSM_CODES.stopped);

    let boss: RoomState = bossRoom();
    if (boss.boss?.kind !== "long_night") throw new Error("expected boss");
    boss = {
      ...boss,
      boss: {
        ...boss.boss,
        hpPhase: 2,
        fsmPhase: "shockwave_windup",
        windupTicksRemaining: 5,
      },
    };
    built = frame(boss);
    expect(built.o).toEqual({ k: "boss", phase: 2 });
    expect(built.n[0]?.[1]).toBe(ENEMY_KIND_CODES.long_night);
    expect(built.n[0]?.[8]).toBe(ENEMY_FSM_CODES.shockwave_windup);
    expect(built.n[0]?.[9]).toBe(5);
    expect(GameFrameSchema.safeParse(built).success).toBe(true);
  });

  it("sets epoch, active/intro tick, ack, and per-recipient player frames", () => {
    const intro = attackRoom();
    const stepped = stepRoom(intro, new Map()).state;
    expect(stepped.phase).toBe("intro");
    expect(frame(stepped, { epoch: 2 })).toMatchObject({ e: 2, t: 1, a: -1 });
    expect(frame(stepped, { epoch: 2, ack: 12 })).toMatchObject({ e: 2, t: 1, a: 12 });
    const active: RoomState = { ...intro, phase: "active", tick: 82, activeTick: 42 };
    expect(frame(active, { epoch: 5 })).toMatchObject({ e: 5, t: 42, a: -1, s: "active" });
    expect(frame(active, { epoch: 5, tick: 99, ack: 3 })).toMatchObject({ t: 99, a: 3 });
    const frames = buildPlayerGameFrames(intro, { epoch: 3, acks: { 1: 5, 2: 9 } });
    expect(frames).toHaveLength(2);
    expect(frames.map((f) => f.a)).toEqual([5, 9]);
    expect(frames.every((f) => f.e === 3 && f.o.k === "attack")).toBe(true);
    for (const f of frames) expect(GameFrameSchema.safeParse(f).success).toBe(true);
  });

  it("stays within the 6 KB frame budget for 4 players, 40 enemies, 64 projectiles, rune and ember objectives", () => {
    const rune = frame(worstRoom(runeRoom([1, 2, 3, 4])), { epoch: 99, ack: 999 });
    const ember = frame(worstRoom(emberRoom([1, 2, 3, 4])), { epoch: 99, ack: 999 });
    expect(GameFrameSchema.safeParse(rune).success).toBe(true);
    expect(GameFrameSchema.safeParse(ember).success).toBe(true);
    const runeBytes = new TextEncoder().encode(encodeFrame(rune)).length;
    const emberBytes = new TextEncoder().encode(encodeFrame(ember)).length;
    expect(rune.p).toHaveLength(4);
    expect(rune.n).toHaveLength(40);
    expect(rune.b).toHaveLength(64);
    expect(runeBytes).toBeLessThanOrEqual(6144);
    expect(emberBytes).toBeLessThanOrEqual(6144);
    expect(decodeFrame(encodeFrame(rune))).toEqual(rune);
  });
});

describe("compact game event builder", () => {
  it("maps every internal event variant to a valid wire tuple code and ordering", () => {
    const events = sampleEvents();
    const batch = buildGameEvents(3, 42, events);
    expect(batch.e).toBe(3);
    expect(batch.t).toBe(42);
    expect(batch.ev).toHaveLength(events.length);
    expect(GameEventsSchema.safeParse(batch).success).toBe(true);
    expect(batch.ev.map((tuple) => tuple[0])).toEqual(
      events.map((event) => toGameEventTuple(event)[0]),
    );
    expect(batch.ev[8]).toEqual(["slam_telegraph", 100, 1.23, -4.57, 3.2, 16]);
    expect(batch.ev[10]).toEqual(["charge_telegraph", 0, 0, 0, 14, 2.2]);
    expect(batch.ev[0]).toEqual(["bonk", 1, 2, 1.23, -2.35]);
    expect(batch.ev[31]).toEqual(["dash", 1, 1, 2]);
    const beam = batch.ev[5];
    expect(beam?.[0]).toBe("beam");
    expect(beam?.[1]).toBe(1);
    expect(beam?.[5]).toBe(10);
    expect(beam?.[7]).toEqual([[100, 3, 0]]);
    expect(beam?.[9]).toBe(0);
  });

  it("caps batches at 128 events, preserves order, and keeps 128 worst-small events ≤ 4 KB", () => {
    const many: GameEvent[] = Array.from({ length: 130 }, (_, index) => ({
      type: "wall_bonk",
      playerId: (index % 4) + 1,
    }));
    const batch = buildGameEvents(0, 10, many);
    expect(batch.ev).toHaveLength(128);
    expect(batch.ev[0]).toEqual(["wall_bonk", 1]);
    expect(batch.ev[127]).toEqual(["wall_bonk", 4]);
    expect(GameEventsSchema.safeParse(batch).success).toBe(true);

    const dashes: GameEvent[] = Array.from({ length: 128 }, (_, index) => ({
      type: "dash",
      playerId: (index % 4) + 1,
      x: -13.99,
      z: -9.99,
      dirX: -0.99,
      dirZ: 0.99,
    }));
    const dashBatch = buildGameEvents(1, 20, dashes);
    expect(dashBatch.ev).toHaveLength(128);
    const encoded = encodeEvents(dashBatch);
    expect(new TextEncoder().encode(encoded).length).toBeLessThanOrEqual(4096);
    expect(GameEventsSchema.safeParse(dashBatch).success).toBe(true);
  });
});

function startRun(players = 2, seed = "K7M2QX"): RunState {
  const lobby = createRun({
    roomCode: "ROOM01",
    nowMs: T0,
    seed,
    players: Array.from({ length: players }, (_, index) => ({
      id: `p${index + 1}`,
      name: `Player ${index + 1}`,
    })),
  });
  const result = applyRunCommand(lobby, { type: "game:start", playerId: "p1" }, T0);
  if (!result.ok) throw new Error(result.error.code);
  return result.state;
}

function clearedDoneAttack(nodeId: string, playerIds: readonly number[]): RoomState {
  let room = createRoomState({
    runSeed: "K7M2QX",
    nodeId,
    roomType: "attack",
    depth: 1,
    layout: layout(),
    encounter: { kind: "attack", waves: [{ waveIndex: 0, batches: [] }] },
    players: playerIds.map((id) => ({ id })),
  });
  for (let i = 0; i < 40; i += 1) room = stepRoom(room, new Map()).state;
  room = stepRoom(room, new Map()).state;
  for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) room = stepRoom(room, new Map()).state;
  return room;
}

function rewardRun(playerCount = 2): RunState {
  let state = startRun(playerCount);
  const vote = state.vote;
  if (!vote) throw new Error("missing map vote");
  const choice = vote.options
    .map((id) => state.map?.nodes.find((node) => node.id === id))
    .find((node) => node?.type === "attack");
  if (!choice) throw new Error("no attack node");
  for (const player of state.players.filter((p) => p.connected)) {
    const next = applyRunCommand(
      state,
      { type: "vote:cast", playerId: player.id, voteId: vote.id, option: choice.id },
      T0 + 10,
    );
    if (!next.ok) throw new Error(next.error.code);
    state = next.state;
    if (state.phase !== "map") break;
  }
  const current = state.currentRoom;
  if (!current) throw new Error("missing room");
  const node = state.map?.nodes.find((candidate) => candidate.id === current.nodeId);
  if (!node || state.runSeed === null) throw new Error("missing node");
  state = {
    ...state,
    currentRoom: {
      nodeId: current.nodeId,
      spec: generateRunRoomSpec(state.runSeed, node, playerCount),
      roomState: clearedDoneAttack(
        current.nodeId,
        state.players.map((player) => player.actorId),
      ),
    },
  };
  state = tickRunRoom(state, new Map(), T0 + 20).state;
  return state;
}

describe("room snapshot builder", () => {
  it("builds a minimal lobby snapshot with optional notice and version", () => {
    const lobby = createRun({
      roomCode: "ROOM01",
      nowMs: T0,
      players: [
        { id: "p1", name: "Ana" },
        { id: "p2", name: "Bo" },
      ],
    });
    const snapshot = buildRoomSnapshot(lobby, {
      serverNow: T0 + 500,
      viewerId: "p1",
      notice: { code: "host_changed", message: "Host changed." },
    });
    expect(snapshot).toMatchObject({
      v: 0,
      serverNow: T0 + 500,
      phase: "lobby",
      room: { code: "ROOM01", hostId: "p1", maxPlayers: 4 },
      you: { playerId: "p1" },
      notice: { code: "host_changed", message: "Host changed." },
    });
    expect(snapshot.players[0]).toEqual({
      id: "p1",
      name: "Ana",
      color: "teal",
      symbol: "circle",
      isHost: true,
      connected: true,
    });
    expect(snapshot.run).toBeUndefined();
    expect(snapshot.map).toBeUndefined();
    expect(snapshot.vote).toBeUndefined();
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
    const encoded = encodeSnapshot(snapshot);
    expect(decodeSnapshot(encoded)).toEqual(snapshot);
  });

  it("builds map and single-option snapshots with map view, run view, and per-player yourVote", () => {
    const started = startRun(2);
    const mapSnapshot = buildRoomSnapshot(started, {
      serverNow: T0 + 500,
      viewerId: "p1",
    });
    expect(mapSnapshot.phase).toBe("map");
    expect(mapSnapshot.run).toMatchObject({
      seed: "K7M2QX",
      currentNodeId: null,
      clearedNodeIds: [],
      boons: [],
      roomsCleared: 0,
      elapsedMs: 500,
    });
    expect(mapSnapshot.map?.nodes).toHaveLength(started.map?.nodes.length ?? 0);
    expect(mapSnapshot.map?.edges).toEqual(
      started.map?.edges.map((edge) => [edge[0], edge[1]]) ?? [],
    );
    expect(mapSnapshot.map?.reachable).toEqual(started.vote?.options ?? []);
    expect(mapSnapshot.map?.current).toBeNull();
    expect(mapSnapshot.vote).toMatchObject({
      id: "map:L1",
      kind: "map",
      votes: {},
      yourVote: null,
      connectedCount: 2,
      deadlineMs: T0 + 20_000,
    });
    expect(mapSnapshot.vote?.options.length).toBeGreaterThanOrEqual(2);
    expect(mapSnapshot.vote?.options[0]?.label.length).toBeGreaterThan(0);
    expect(RoomSnapshotSchema.safeParse(mapSnapshot).success).toBe(true);

    const vote = started.vote;
    const option = vote?.options[0];
    if (!vote || !option) throw new Error("missing vote");
    const cast = applyRunCommand(
      started,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option },
      T0 + 10,
    );
    if (!cast.ok) throw new Error(cast.error.code);
    const afterCast = buildRoomSnapshot(cast.state, {
      serverNow: T0 + 600,
      viewerId: "p1",
    });
    expect(afterCast.vote?.yourVote).toBe(option);
    expect(afterCast.vote?.votes).toEqual({ p1: option });
    const viewer2 = buildRoomSnapshot(cast.state, {
      serverNow: T0 + 600,
      viewerId: "p2",
    });
    expect(viewer2.vote?.yourVote).toBeNull();
    expect(cast.state.version).toBeGreaterThan(started.version);
    expect(isStaleSnapshot(started.version, cast.state.version)).toBe(false);
    expect(shouldApplySnapshot(cast.state.version, started.version)).toBe(false);

    const bossId = started.map?.bossNodeId ?? "n6-0";
    const single: RunState = {
      ...started,
      vote: null,
      singleOption: { nodeId: bossId, deadlineMs: T0 + 3000 },
      reachableNodeIds: [bossId],
    };
    const singleSnapshot = buildRoomSnapshot(single, {
      serverNow: T0 + 700,
      viewerId: "p1",
    });
    expect(singleSnapshot.vote).toBeUndefined();
    expect(singleSnapshot.singleOption).toEqual({
      nodeId: bossId,
      deadlineMs: T0 + 3000,
    });
    expect(RoomSnapshotSchema.safeParse(singleSnapshot).success).toBe(true);
  });

  it("builds room snapshots with roomMeta/roomScene and player state", () => {
    let state = startRun(2);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const choice = vote.options
      .map((id) => state.map?.nodes.find((node) => node.id === id))
      .find((node) => node?.type === "attack");
    if (!choice) throw new Error("no attack node");
    for (const player of state.players.filter((p) => p.connected)) {
      const next = applyRunCommand(
        state,
        { type: "vote:cast", playerId: player.id, voteId: vote.id, option: choice.id },
        T0 + 10,
      );
      if (!next.ok) throw new Error(next.error.code);
      state = next.state;
    }
    expect(state.phase).toBe("room");
    const snapshot = buildRoomSnapshot(state, { serverNow: T0 + 900, viewerId: "p1" });
    expect(snapshot.phase).toBe("room");
    expect(snapshot.roomMeta).toMatchObject({
      nodeId: choice.id,
      type: "attack",
      title: choice.name,
      roomPhase: "intro",
      objectiveText: "Clear the room.",
      playerCount: 2,
    });
    expect(snapshot.roomScene).toMatchObject({
      archetype: state.currentRoom?.spec.layout.archetype,
      halfW: state.currentRoom?.spec.layout.halfW,
      halfD: state.currentRoom?.spec.layout.halfD,
      objectiveKind: "attack",
    });
    expect(snapshot.roomScene?.playerSpawns).toHaveLength(4);
    expect(snapshot.roomScene?.portals.length).toBeGreaterThan(0);
    expect(snapshot.map?.current).toBe(choice.id);
    expect(snapshot.run?.currentNodeId).toBe(choice.id);
    expect(
      snapshot.players.every((p) => p.hp === 100 && p.maxHp === 100 && p.status === "up"),
    ).toBe(true);
    expect(snapshot.vote).toBeUndefined();
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
    const encoded = encodeSnapshot(snapshot);
    expect(decodeSnapshot(encoded)).toEqual(snapshot);
  });

  it("builds reward snapshots with boon vote options and no room meta", () => {
    const state = rewardRun(2);
    expect(state.phase).toBe("reward");
    const snapshot = buildRoomSnapshot(state, { serverNow: T0 + 2000, viewerId: "p1" });
    expect(snapshot.phase).toBe("reward");
    expect(snapshot.roomMeta).toBeUndefined();
    expect(snapshot.roomScene).toBeUndefined();
    expect(snapshot.vote?.kind).toBe("reward");
    expect(snapshot.vote?.options).toHaveLength(3);
    expect(snapshot.vote?.connectedCount).toBe(2);
    for (const option of snapshot.vote?.options ?? []) {
      expect(option.label.length).toBeGreaterThan(0);
      expect(["common", "rare", "cursed"]).toContain(option.rarity);
      expect(option.tierBefore).toBeGreaterThanOrEqual(0);
      expect(option.tierAfter).toBeGreaterThanOrEqual(1);
      expect(option.description?.length ?? 0).toBeGreaterThan(0);
    }
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("builds results snapshots with results payload and frozen elapsed time, under snapshot budgets", () => {
    let state = startRun(2);
    state = { ...state, lastInputAtMs: T0 + 10 };
    const timedOut = advanceRunClock(state, T0 + 20 + 45 * 60 * 1000 + 1);
    expect(timedOut.phase).toBe("results");
    const snapshot = buildRoomSnapshot(timedOut, {
      serverNow: T0 + 3_000_000,
      viewerId: "p2",
    });
    expect(snapshot.phase).toBe("results");
    expect(snapshot.results).toMatchObject({
      outcome: "defeat",
      reason: "time_cap",
      seed: "K7M2QX",
      roomsCleared: 0,
    });
    expect(snapshot.run?.elapsedMs).toBe(snapshot.results?.durationMs);
    expect(snapshot.vote).toBeUndefined();
    expect(snapshot.roomMeta).toBeUndefined();
    expect(snapshot.roomScene).toBeUndefined();
    expect(snapshot.singleOption).toBeUndefined();
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
    const encoded = encodeSnapshot(snapshot);
    expect(new TextEncoder().encode(encoded).length).toBeLessThanOrEqual(16_384);
    expect(decodeSnapshot(encoded)).toEqual(snapshot);
  });

  it("builds snapshots for all objective texts and validates lobby/room visibility rules", () => {
    const texts = [
      objectiveTextForRoom(attackRoom()),
      objectiveTextForRoom(defendRoom()),
      objectiveTextForRoom(runeRoom()),
      objectiveTextForRoom(emberRoom()),
      objectiveTextForRoom(eliteRoom()),
      objectiveTextForRoom(bossRoom()),
    ];
    expect(new Set(texts).size).toBe(6);
    const snapshot: RoomSnapshot = buildRoomSnapshot(startRun(1), {
      serverNow: T0,
      viewerId: "p1",
    });
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });
});
