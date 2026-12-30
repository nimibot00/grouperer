import type { InputFrame } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  AttackEncounterSpec,
  DefendEncounterSpec,
  EnemyCounts,
  LayoutSpec,
  RoomState,
  RoomStepResult,
  StaticCircle,
} from "../src/index.js";
import {
  applyRoomClearRecovery,
  createRoomState,
  getRoomObjective,
  HEARTH_HP,
  hashValue,
  neutralInput,
  ROOM_CLEARED_TICKS,
  ROOM_FAILED_TICKS,
  SPAWN_IFRAMES_TICKS,
  stepRoom,
} from "../src/index.js";

function counts(patch: Partial<EnemyCounts> = {}): EnemyCounts {
  return { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0, ...patch };
}

function frame(patch: Partial<InputFrame> = {}): InputFrame {
  return { ...neutralInput(patch.viewTick ?? 0), ...patch };
}

function customLayout(options: {
  halfW?: number;
  halfD?: number;
  spawns?: { x: number; z: number }[];
  portals?: { x: number; z: number }[];
  hearth?: { x: number; z: number };
}): LayoutSpec {
  const halfW = options.halfW ?? 8;
  const halfD = options.halfD ?? 6;
  const portals = options.portals ?? [{ x: 0, z: -2 }];
  const spawns = options.spawns ?? [
    { x: -4, z: 0 },
    { x: 2, z: 0 },
    { x: 4, z: 2 },
    { x: -2, z: 4 },
  ];
  const staticCircles: StaticCircle[] = [];
  if (options.hearth) {
    staticCircles.push({ x: options.hearth.x, z: options.hearth.z, r: 1.1, kind: "hearth" });
  }
  return {
    archetype: "open",
    halfW,
    halfD,
    staticCircles,
    playerSpawns: spawns,
    portals,
    ...(options.hearth ? { hearth: options.hearth } : {}),
  };
}

function attackEncounter(
  waves: { atTick: number; portal: number; enemies: EnemyCounts }[][],
): AttackEncounterSpec {
  return {
    kind: "attack",
    waves: waves.map((batches, waveIndex) => ({
      waveIndex,
      batches: batches.map((b) => ({
        portal: b.portal,
        atTick: b.atTick,
        enemies: b.enemies,
      })),
    })),
  };
}

function defendEncounter(
  durationTicks: number,
  batches: { portal: number; atTick: number; focus: "hearth" | "players"; enemies: EnemyCounts }[],
): DefendEncounterSpec {
  return { kind: "defend", durationTicks, batches };
}

function advance(
  state: RoomState,
  inputs: ReadonlyMap<number, InputFrame> = new Map(),
): RoomStepResult {
  return stepRoom(state, inputs);
}

function introState(input: Parameters<typeof createRoomState>[0]): RoomState {
  let state = createRoomState(input);
  expect(state.phase).toBe("intro");
  for (let i = 0; i < 40; i += 1) state = advance(state).state;
  expect(state.phase).toBe("active");
  expect(state.tick).toBe(40);
  expect(state.activeTick).toBe(0);
  return state;
}

describe("room state creation", () => {
  it("creates an attack room with frozen-like defaults and 1-4 players at their spawn slots", () => {
    const layout = customLayout({});
    const encounter = attackEncounter([
      [{ atTick: 20, portal: 0, enemies: counts({ gloomling: 1 }) }],
    ]);
    const state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout,
      encounter,
      players: [{ id: 2 }, { id: 1 }],
    });
    expect(state.phase).toBe("intro");
    expect(state.tick).toBe(0);
    expect(state.hearth).toBeNull();
    expect(state.defendTimerTicks).toBe(0);
    expect(state.players.map((p) => p.id)).toEqual([1, 2]);
    expect(state.players.find((p) => p.id === 1)?.slot).toBe(1);
    expect(state.players.find((p) => p.id === 2)?.slot).toBe(0);
    // Roster slot 0 uses spawn 0 even for player id 2.
    expect(state.players.find((p) => p.id === 2)?.actor.x).toBe(layout.playerSpawns[0]?.x);
    expect(state.players.every((p) => p.actor.status === "up" && p.actor.hp === 100)).toBe(true);
    expect(state.nextEnemyId).toBe(100);
    expect(getRoomObjective(state)).toMatchObject({
      kind: "attack",
      wave: 1,
      wavesTotal: 1,
      alive: 0,
      pending: 1,
    });
  });

  it("creates a defend room with Hearth HP 180 and the encounter timer", () => {
    const layout = customLayout({ hearth: { x: 1, z: 0 } });
    const state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(900, []),
      players: [{ id: 1 }],
    });
    expect(state.hearth).toMatchObject({ x: 1, z: 0, radius: 1.1, hp: HEARTH_HP, maxHp: 180 });
    expect(state.defendTimerTicks).toBe(900);
    expect(getRoomObjective(state)).toMatchObject({
      kind: "defend",
      timerTicks: 900,
      timerTotalTicks: 900,
      hearthHp: 180,
      hearthMaxHp: 180,
    });
  });

  it("applies Hearty Stew bonus max HP to players", () => {
    const state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout: customLayout({}),
      encounter: attackEncounter([[]]),
      players: [{ id: 1 }, { id: 2 }],
      boons: { hearty_stew: 2 },
    });
    for (const player of state.players) {
      expect(player.actor.maxHp).toBe(140);
      expect(player.actor.hp).toBe(140);
    }
  });

  it("rejects invalid room setup inputs", () => {
    const layout = customLayout({});
    const attack = attackEncounter([[]]);
    const defend = defendEncounter(10, []);
    const base = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack" as const,
      depth: 1,
      layout,
      encounter: attack,
      players: [{ id: 1 }],
    };
    expect(() => createRoomState({ ...base, runSeed: "" })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, depth: 0 })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, depth: 5 })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, players: [] })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, players: [{ id: 5 }] })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, players: [{ id: 1 }, { id: 1 }] })).toThrow(RangeError);
    expect(() => createRoomState({ ...base, roomType: "defend", encounter: attack })).toThrow(
      RangeError,
    );
    expect(() => createRoomState({ ...base, roomType: "attack", encounter: defend })).toThrow(
      RangeError,
    );
    expect(() =>
      createRoomState({ ...base, encounter: { kind: "boss", bossKind: "long_night" } }),
    ).toThrow(RangeError);
    expect(() => createRoomState({ ...base, roomType: "defend", encounter: defend })).toThrow();
    expect(() =>
      createRoomState({
        ...base,
        roomType: "defend",
        layout: customLayout({ hearth: { x: 0, z: 0 } }),
        encounter: defendEncounter(10, [
          { portal: 5, atTick: 0, focus: "players", enemies: counts() },
        ]),
      }),
    ).toThrow(RangeError);
    expect(() => createRoomState({ ...base, maxActiveTicks: -1 })).toThrow(RangeError);
  });
});

describe("room intro and terminal phases", () => {
  it("intro lasts 40 ticks: inputs closed, spawn i-frames applied at active start, attack wave_start event", () => {
    const layout = customLayout({
      spawns: [
        { x: 0, z: 0 },
        { x: 2, z: 0 },
        { x: 4, z: 0 },
        { x: 6, z: 0 },
      ],
    });
    let state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout,
      encounter: attackEncounter([[]]),
      players: [{ id: 1 }],
    });
    const input = new Map([[1, frame({ moveX: 1, fire: true, dash: true, viewTick: 0 })]]);
    for (let i = 0; i < 39; i += 1) {
      const result = advance(state, input);
      state = result.state;
      expect(state.phase).toBe("intro");
      expect(result.events).toEqual([]);
      expect(state.players[0]?.actor.x).toBe(0);
    }
    expect(state.phaseTicks).toBe(39);
    const transition = advance(state, input);
    expect(transition.state.phase).toBe("active");
    expect(transition.state.tick).toBe(40);
    expect(transition.state.activeStartTick).toBe(40);
    expect(transition.state.activeTick).toBe(0);
    expect(transition.state.players[0]?.actor.x).toBe(0);
    expect(transition.state.players[0]?.actor.invulnerableTicks).toBe(SPAWN_IFRAMES_TICKS);
    expect(transition.events).toEqual([{ type: "wave_start", waveIndex: 0, wavesTotal: 1 }]);
  });

  it("does not emit wave_start on defend intro completion", () => {
    let state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout: customLayout({ hearth: { x: 0, z: -2 } }),
      encounter: defendEncounter(50, []),
      players: [{ id: 1 }],
    });
    const events = [];
    for (let i = 0; i < 40; i += 1) {
      const result = advance(state);
      state = result.state;
      events.push(...result.events);
    }
    expect(state.phase).toBe("active");
    expect(events).toEqual([]);
  });

  it("cleared/failed phases last 24 frozen ticks then mark done and become inert", () => {
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout: customLayout({
        hearth: { x: 0, z: 0 },
        spawns: [
          { x: 0, z: 2 },
          { x: 2, z: 2 },
          { x: 4, z: 2 },
          { x: 6, z: 2 },
        ],
      }),
      encounter: defendEncounter(1, []),
      players: [{ id: 1 }],
    });
    state = advance(state).state;
    expect(state.phase).toBe("cleared");
    expect(state.phaseTicks).toBe(0);
    const before = state.players[0];
    const moveInput = new Map([[1, frame({ moveX: 1, viewTick: state.activeTick })]]);
    for (let i = 1; i <= ROOM_CLEARED_TICKS; i += 1) {
      const result = advance(state, moveInput);
      state = result.state;
      expect(result.events).toEqual([]);
      expect(state.phase).toBe("cleared");
      expect(state.phaseTicks).toBe(i);
      expect(state.done).toBe(i === ROOM_CLEARED_TICKS);
    }
    expect(state.players[0]?.actor.x).toBe(before?.actor.x);
    const doneTick = state.tick;
    const afterDone = advance(state, moveInput);
    expect(afterDone.state).toBe(state);
    expect(afterDone.events).toEqual([]);
    expect(afterDone.state.tick).toBe(doneTick);
  });
});

describe("Attack room script", () => {
  it("schedules spawn telegraphs at batch atTick, materializes after 24 ticks, and emits spawn events", () => {
    const layout = customLayout({
      halfW: 8,
      halfD: 6,
      spawns: [
        { x: -4, z: 0 },
        { x: 3, z: 0 },
        { x: 4, z: 2 },
        { x: -2, z: 4 },
      ],
      portals: [{ x: 2, z: 0 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout,
      encounter: attackEncounter([[{ atTick: 20, portal: 0, enemies: counts({ gloomling: 1 }) }]]),
      players: [{ id: 1, hp: 100 }],
    });
    // Active ticks 0..19: no spawn events yet.
    for (let i = 0; i < 20; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(result.events).toEqual([]);
    }
    expect(state.activeTick).toBe(20);
    const telegraph = advance(state);
    state = telegraph.state;
    expect(telegraph.events).toEqual([
      { type: "spawn_telegraph", portal: 0, x: 2, z: 0, endTick: 44, count: 1 },
    ]);
    expect(state.pendingSpawns).toHaveLength(1);
    for (let i = 0; i < 23; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(result.events.some((e) => e.type === "spawn")).toBe(false);
    }
    expect(state.activeTick).toBe(44);
    const spawnStep = advance(state);
    state = spawnStep.state;
    const spawn = spawnStep.events.find((e) => e.type === "spawn");
    expect(spawn).toEqual({
      type: "spawn",
      enemyId: 100,
      kind: "gloomling",
      x: 2,
      z: 0,
      portal: 0,
    });
    expect(state.enemies).toHaveLength(1);
    expect(state.enemies[0]?.actor.id).toBe(100);
    expect(state.enemies[0]?.actor.kind).toBe("gloomling");
    expect(state.pendingSpawns).toEqual([]);
    expect(state.nextEnemyId).toBe(101);
    expect(getRoomObjective(state)).toMatchObject({ alive: 1, pending: 0 });
  });

  it("runs two waves, waits a 30-tick beat, and clears with recovery after the last enemy dies", () => {
    const layout = customLayout({
      spawns: [
        { x: -4, z: 0 },
        { x: 2, z: 0 },
        { x: 4, z: 2 },
        { x: -2, z: 4 },
      ],
      portals: [{ x: 0, z: 0 }],
    });
    const encounter = attackEncounter([
      [{ atTick: 0, portal: 0, enemies: counts({ skitter: 1 }) }],
      [{ atTick: 0, portal: 0, enemies: counts({ skitter: 1 }) }],
    ]);
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout,
      encounter,
      players: [{ id: 1, hp: 50 }],
    });
    const log: { tick: number; events: RoomStepResult["events"] }[] = [];
    let killTick0 = -1;
    let wave1StartTick = -1;
    let clearTick = -1;
    for (let i = 0; i < 140 && state.phase === "active"; i += 1) {
      const enemy = state.enemies[0];
      const player = state.players[0];
      const inputs = new Map<number, InputFrame>();
      if (enemy && player) {
        const dx = enemy.actor.x - player.actor.x;
        const dz = enemy.actor.z - player.actor.z;
        const len = Math.hypot(dx, dz);
        inputs.set(
          1,
          frame({
            aimX: len > 1e-9 ? dx / len : 1,
            aimY: len > 1e-9 ? dz / len : 0,
            fire: true,
            viewTick: state.activeTick,
          }),
        );
      }
      const result = advance(state, inputs);
      for (const event of result.events) {
        if (event.type === "kill" && state.waveIndex === 0 && killTick0 < 0) {
          killTick0 = state.activeTick;
        }
        if (event.type === "wave_start" && event.waveIndex === 1) {
          wave1StartTick = state.activeTick;
        }
        if (event.type === "room_clear") clearTick = state.activeTick;
      }
      log.push({ tick: state.activeTick, events: result.events });
      state = result.state;
    }
    expect(killTick0).toBeGreaterThanOrEqual(0);
    expect(wave1StartTick).toBe(killTick0 + 30);
    expect(clearTick).toBeGreaterThan(wave1StartTick);
    expect(state.phase).toBe("cleared");
    expect(state.enemies).toEqual([]);
    expect(state.pendingSpawns).toEqual([]);
    expect(state.players[0]?.actor.hp).toBe(65); // 50 + 15% of 100 on room clear
    expect(state.stats.team.kills).toBe(2);
    expect(state.stats.players[1]?.kills).toBe(2);
    expect(state.stats.players[1]?.damageDealt).toBeGreaterThanOrEqual(36);
    expect(
      log.some((entry) => entry.events.some((e) => e.type === "wave_start" && e.waveIndex === 1)),
    ).toBe(true);
    // Cleared cooldown countdown to done.
    for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) state = advance(state).state;
    expect(state.done).toBe(true);
  });

  it("wipes when all players are downed/out and fails with 24-tick failed phase", () => {
    const layout = customLayout({
      spawns: [
        { x: 0, z: 0 },
        { x: 2, z: 0 },
        { x: 4, z: 0 },
        { x: 6, z: 0 },
      ],
      portals: [{ x: 0, z: 0 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout,
      encounter: attackEncounter([[{ atTick: 0, portal: 0, enemies: counts({ skitter: 1 }) }]]),
      players: [{ id: 1, hp: 5, maxHp: 100 }],
    });
    let failed = false;
    for (let i = 0; i < 80 && !failed; i += 1) {
      const result = advance(state);
      state = result.state;
      if (state.phase === "failed") {
        failed = true;
        expect(state.failureReason).toBe("wipe");
        expect(result.events).toContainEqual(
          expect.objectContaining({ type: "room_failed", reason: "wipe" }),
        );
        expect(result.events.some((e) => e.type === "downed")).toBe(true);
      }
    }
    expect(failed).toBe(true);
    expect(state.players[0]?.actor.status).toBe("downed");
    expect(state.stats.team.downs).toBe(1);
    expect(state.stats.players[1]?.downs).toBe(1);
    for (let i = 0; i < ROOM_FAILED_TICKS; i += 1) state = advance(state).state;
    expect(state.phase).toBe("failed");
    expect(state.done).toBe(true);
  });

  it("fails with time_cap when maxActiveTicks is exceeded", () => {
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "attack",
      depth: 1,
      layout: customLayout({}),
      encounter: attackEncounter([[{ atTick: 0, portal: 0, enemies: counts({ skitter: 1 }) }]]),
      players: [{ id: 1 }],
      maxActiveTicks: 3,
    });
    for (let i = 0; i < 3; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(state.phase).toBe("active");
      expect(state.failureReason).toBeNull();
    }
    expect(state.activeTick).toBe(3);
    const capped = advance(state);
    state = capped.state;
    expect(state.phase).toBe("failed");
    expect(state.failureReason).toBe("time_cap");
    expect(capped.events).toContainEqual(
      expect.objectContaining({ type: "room_failed", reason: "time_cap" }),
    );
    expect(state.activeTick).toBe(4);
    for (let i = 0; i < ROOM_FAILED_TICKS; i += 1) state = advance(state).state;
    expect(state.done).toBe(true);
  });
});

describe("Defend room script and Hearth", () => {
  it("clears at timer 0, crumbles enemies/pending spawns, and applies recovery", () => {
    const layout = customLayout({
      hearth: { x: 0, z: 0 },
      spawns: [
        { x: -2, z: 3 },
        { x: 0, z: 3 },
        { x: 2, z: 3 },
        { x: 4, z: 3 },
      ],
      portals: [{ x: 0, z: -3 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(5, [
        { portal: 0, atTick: 0, focus: "players", enemies: counts({ skitter: 1 }) },
      ]),
      players: [
        { id: 1, hp: 50, maxHp: 100 },
        { id: 2, status: "downed", hp: 0, maxHp: 100 },
      ],
    });
    const events = [];
    for (let i = 0; i < 5; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
      if (i < 4) {
        expect(state.phase).toBe("active");
        expect(state.defendTimerTicks).toBe(4 - i);
      }
    }
    expect(state.phase).toBe("cleared");
    expect(state.defendTimerTicks).toBe(0);
    expect(state.pendingSpawns).toEqual([]);
    expect(state.enemies).toEqual([]);
    expect(state.projectiles).toEqual([]);
    expect(events.some((e) => e.type === "spawn")).toBe(false);
    expect(events.some((e) => e.type === "spawn_telegraph")).toBe(true);
    expect(events.some((e) => e.type === "room_clear")).toBe(true);
    expect(state.players.find((p) => p.id === 1)?.actor.hp).toBe(65);
    const revived = state.players.find((p) => p.id === 2);
    expect(revived?.actor.status).toBe("up");
    expect(revived?.actor.hp).toBe(35);
    expect(revived?.actor.invulnerableTicks).toBe(SPAWN_IFRAMES_TICKS);
    expect(revived?.actor.x).toBe(layout.playerSpawns[1]?.x);
    expect(state.stats.team.revives).toBe(0);
  });

  it("applies room-clear recovery math for Second Helpings and Hearty Stew", () => {
    const layout = customLayout({
      hearth: { x: 0, z: -2 },
      spawns: [
        { x: -3, z: 2 },
        { x: 0, z: 2 },
        { x: 3, z: 2 },
        { x: 5, z: 2 },
      ],
      portals: [{ x: 0, z: -3 }],
    });
    const state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(10, []),
      players: [
        { id: 1, hp: 50, maxHp: 140 },
        { id: 2, status: "downed", hp: 0, maxHp: 140 },
        { id: 3, status: "out", hp: 0, maxHp: 140 },
      ],
      boons: { hearty_stew: 2, second_helpings: 1 },
    });
    const recovered = applyRoomClearRecovery(state.players, layout, state.modifiers);
    const p1 = recovered.find((p) => p.id === 1);
    expect(p1?.actor).toMatchObject({ hp: 88, maxHp: 140, status: "up" }); // round(140*0.27)=38
    const p2 = recovered.find((p) => p.id === 2);
    expect(p2?.actor).toMatchObject({
      hp: 49, // round(140*0.35)
      maxHp: 140,
      status: "up",
      solid: true,
      invulnerableTicks: SPAWN_IFRAMES_TICKS,
      x: 0,
      z: 2,
    });
    expect(p2?.sim.x).toBe(0);
    expect(p2?.sim.z).toBe(2);
    expect(p2?.bleedoutTicks).toBe(0);
    const p3 = recovered.find((p) => p.id === 3);
    expect(p3?.actor).toMatchObject({ hp: 49, status: "up", solid: true, x: 3, z: 2 });

    const basePlayer = state.players[0];
    if (!basePlayer) throw new Error("missing player");
    const capped = applyRoomClearRecovery(
      [
        {
          ...basePlayer,
          actor: { ...basePlayer.actor, hp: 130, maxHp: 140, status: "up" },
        },
      ],
      layout,
      state.modifiers,
    );
    expect(capped[0]?.actor.hp).toBe(140);
  });

  it("Hearth-focused Bulwark slams the Hearth for 18 with telegraph/impact events", () => {
    const layout = customLayout({
      hearth: { x: 0, z: 0 },
      spawns: [
        { x: -5, z: 3 },
        { x: 0, z: 4 },
        { x: 2, z: 4 },
        { x: 4, z: 4 },
      ],
      portals: [{ x: 0, z: -2.1 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(120, [
        { portal: 0, atTick: 0, focus: "hearth", enemies: counts({ bulwark: 1 }) },
      ]),
      players: [{ id: 1 }],
    });
    const events = [];
    for (let i = 0; i < 50; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    const telegraph = events.find((e) => e.type === "slam_telegraph");
    expect(telegraph).toMatchObject({
      type: "slam_telegraph",
      enemyId: 100,
      x: 0,
      z: -2.1,
      radius: 3.2,
    });
    const impact = events.find((e) => e.type === "slam_impact");
    expect(impact).toMatchObject({ type: "slam_impact", hearthHit: true, playerIds: [] });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "hearth_damage",
        amount: 18,
        hp: 162,
        source: "bulwark",
      }),
    );
    expect(state.hearth?.hp).toBe(162);
    expect(state.stats.team.hearthDamageTaken).toBe(18);
    expect(state.phase).toBe("active");
    expect(state.players[0]?.actor.hp).toBe(100);
  });

  it("Skitters target the Hearth in any Defend pack; Spitter orbs damage the Hearth", () => {
    const layout = customLayout({
      halfD: 8,
      hearth: { x: 0, z: 0 },
      spawns: [
        { x: -5, z: 4 },
        { x: 5, z: 4 },
        { x: 2, z: 5 },
        { x: 4, z: 5 },
      ],
      portals: [
        { x: 0, z: -1.55 },
        { x: 0, z: -7 },
      ],
    });
    let skitterState = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(100, [
        { portal: 0, atTick: 0, focus: "players", enemies: counts({ skitter: 1 }) },
      ]),
      players: [{ id: 1 }],
    });
    const skitterEvents = [];
    for (let i = 0; i < 35; i += 1) {
      const result = advance(skitterState);
      skitterEvents.push(...result.events);
      skitterState = result.state;
    }
    expect(skitterEvents).toContainEqual(
      expect.objectContaining({ type: "hearth_damage", amount: 7, source: "skitter" }),
    );
    expect(skitterState.hearth?.hp).toBe(173);
    expect(skitterState.players[0]?.actor.hp).toBe(100);

    let spitterState = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(120, [
        { portal: 1, atTick: 0, focus: "hearth", enemies: counts({ spitter: 1 }) },
      ]),
      players: [{ id: 1 }],
    });
    const spitterEvents = [];
    for (let i = 0; i < 80; i += 1) {
      const result = advance(spitterState);
      spitterEvents.push(...result.events);
      spitterState = result.state;
    }
    expect(spitterEvents.some((e) => e.type === "orb_spawn")).toBe(true);
    expect(spitterEvents).toContainEqual(
      expect.objectContaining({ type: "orb_hit_hearth", damage: 12 }),
    );
    expect(spitterState.hearth?.hp).toBe(168);
    expect(spitterState.players[0]?.actor.hp).toBe(100);
  });

  it("fails with hearth_destroyed when Hearth HP reaches 0", () => {
    const layout = customLayout({
      hearth: { x: 0, z: 0 },
      spawns: [
        { x: -5, z: 3 },
        { x: 0, z: 4 },
        { x: 2, z: 4 },
        { x: 4, z: 4 },
      ],
      portals: [{ x: 0, z: -2.1 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(120, [
        { portal: 0, atTick: 0, focus: "hearth", enemies: counts({ bulwark: 1 }) },
      ]),
      players: [{ id: 1 }],
    });
    // Advance to just before the slam impact and set Hearth HP low.
    for (let i = 0; i < 42; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(state.phase).toBe("active");
    }
    expect(state.hearth).not.toBeNull();
    if (state.hearth) state = { ...state, hearth: { ...state.hearth, hp: 5 } };
    const impact = advance(state);
    state = impact.state;
    expect(state.phase).toBe("failed");
    expect(state.failureReason).toBe("hearth_destroyed");
    expect(state.hearth?.hp).toBe(0);
    expect(impact.events).toContainEqual(
      expect.objectContaining({ type: "room_failed", reason: "hearth_destroyed" }),
    );
    expect(state.stats.team.hearthDamageTaken).toBe(5);
    for (let i = 0; i < ROOM_FAILED_TICKS; i += 1) state = advance(state).state;
    expect(state.done).toBe(true);
  });
});

describe("room player lifecycle", () => {
  it("revives a downed ally within 2.2 u after a 2.5 s channel; no stacking; stats credited", () => {
    const layout = customLayout({
      hearth: { x: 4, z: 0 },
      spawns: [
        { x: -2, z: 0 },
        { x: -1.5, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 2 },
      ],
      portals: [{ x: 4, z: -2 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(200, []),
      players: [{ id: 1 }, { id: 2, status: "downed", hp: 0 }],
    });
    const interact = new Map([[1, frame({ interact: true, viewTick: 0 })]]);
    let revivedTick = -1;
    const events = [];
    for (let i = 0; i < 50; i += 1) {
      const result = advance(state, interact);
      events.push(...result.events);
      state = result.state;
      void i;
    }
    expect(events.filter((e) => e.type === "revive_complete")).toHaveLength(1);
    revivedTick = events.findIndex((e) => e.type === "revive_complete");
    expect(revivedTick).toBeGreaterThanOrEqual(0);
    const p2 = state.players.find((p) => p.id === 2);
    expect(p2?.actor.status).toBe("up");
    expect(p2?.actor.hp).toBe(50);
    expect(p2?.actor.invulnerableTicks).toBeGreaterThan(0);
    expect(state.stats.team.revives).toBe(1);
    expect(state.stats.players[1]?.revives).toBe(1);
    expect(state.stats.players[2]?.revives).toBe(0);

    // Helping Hands tier 1 reduces channel to 38 ticks and raises revive HP to 60%.
    let fast = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(200, []),
      players: [{ id: 1 }, { id: 2, status: "downed", hp: 0 }],
      boons: { helping_hands: 1 },
    });
    for (let i = 0; i < 37; i += 1) fast = advance(fast, interact).state;
    expect(fast.players.find((p) => p.id === 2)?.actor.status).toBe("downed");
    fast = advance(fast, interact).state;
    expect(fast.players.find((p) => p.id === 2)?.actor).toMatchObject({ status: "up", hp: 60 });
  });

  it("bleeds downed players out to out after 500 ticks without failing while an ally stands", () => {
    const layout = customLayout({
      hearth: { x: 4, z: 0 },
      spawns: [
        { x: -2, z: 0 },
        { x: -1.5, z: 0 },
        { x: 2, z: 2 },
        { x: 4, z: 2 },
      ],
      portals: [{ x: 4, z: -2 }],
    });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(600, []),
      players: [{ id: 1 }, { id: 2, status: "downed", hp: 0 }],
    });
    const events = [];
    for (let i = 0; i < 499; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    expect(state.players.find((p) => p.id === 2)?.actor.status).toBe("downed");
    const outStep = advance(state);
    events.push(...outStep.events);
    state = outStep.state;
    expect(state.players.find((p) => p.id === 2)?.actor.status).toBe("out");
    expect(state.players.find((p) => p.id === 2)?.actor.solid).toBe(false);
    expect(events.some((e) => e.type === "out" && e.playerId === 2)).toBe(true);
    expect(state.phase).toBe("active");
  });

  it("stepRoom does not mutate the input state", () => {
    const layout = customLayout({ hearth: { x: 0, z: -2 } });
    let state = introState({
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "defend",
      depth: 1,
      layout,
      encounter: defendEncounter(100, [
        { portal: 0, atTick: 0, focus: "players", enemies: counts({ gloomling: 1 }) },
      ]),
      players: [{ id: 1, hp: 80 }],
    });
    for (let i = 0; i < 30; i += 1) state = advance(state).state;
    const before = hashValue(state);
    const inputs = new Map([[1, frame({ moveX: 1, fire: true, viewTick: state.activeTick })]]);
    const result = advance(state, inputs);
    expect(hashValue(state)).toBe(before);
    expect(result.state).not.toBe(state);
  });
});

describe("generated room specs integration", () => {
  it("creates attack and defend rooms from generated layout/encounter specs", () => {
    // Imported lazily to keep this suite focused on the room scripts.
    return import("../src/index.js").then(({ generateRoomLayout, generateEncounterSpec }) => {
      for (const [roomType, depth, players] of [
        ["attack", 1, 2],
        ["defend", 4, 4],
      ] as const) {
        const layoutKind = roomType === "defend" ? "defend" : "attack";
        const layoutResult = generateRoomLayout({
          runSeed: "K7M2QX",
          nodeId: `n${depth}-0`,
          kind: layoutKind,
          depth,
          playerCount: players,
        });
        expect(layoutResult.fallbackUsed).toBe(false);
        const encounter = generateEncounterSpec({
          runSeed: "K7M2QX",
          nodeId: `n${depth}-0`,
          kind: roomType,
          depth,
          playerCount: players,
          portalCount: layoutResult.layout.portals.length,
        });
        const state = createRoomState({
          runSeed: "K7M2QX",
          nodeId: `n${depth}-0`,
          roomType,
          depth,
          layout: layoutResult.layout,
          encounter,
          players: Array.from({ length: players }, (_, i) => ({ id: (i + 1) as 1 | 2 | 3 | 4 })),
        });
        expect(state.phase).toBe("intro");
        expect(state.players).toHaveLength(players);
        if (roomType === "defend") {
          expect(state.hearth?.hp).toBe(180);
          expect(state.defendTimerTicks).toBe([900, 1000, 1100, 1200][depth - 1]);
        }
        let current = state;
        for (let i = 0; i < 45; i += 1) current = advance(current).state;
        expect(current.phase).toBe("active");
      }
    });
  });
});
