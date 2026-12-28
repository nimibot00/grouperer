import type { GlyphId, InputFrame } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  EnemyCounts,
  LayoutSpec,
  PuzzleHarassEncounterSpec,
  RoomPlayerState,
  RoomState,
  RoomStepResult,
  RunePuzzleSpec,
  RuneRoomState,
  StaticCircle,
} from "../src/index.js";
import {
  createRoomState,
  generateEncounterSpec,
  generateRoomLayout,
  getRoomObjective,
  ROOM_CLEARED_TICKS,
  stepRoom,
} from "../src/index.js";

function runeOf(state: RoomState): RuneRoomState {
  if (state.puzzle?.kind !== "rune") throw new Error("expected rune puzzle");
  return state.puzzle;
}

function counts(patch: Partial<EnemyCounts> = {}): EnemyCounts {
  return { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0, ...patch };
}

function customLayout(
  spawns: { x: number; z: number }[],
  portals: { x: number; z: number }[] = [{ x: 0, z: -5 }],
  staticCircles: StaticCircle[] = [],
): LayoutSpec {
  return {
    archetype: "open",
    halfW: 8,
    halfD: 6,
    staticCircles,
    playerSpawns: spawns,
    portals,
  };
}

function runePuzzle(
  pads: { x: number; z: number; glyph: GlyphId }[],
  sequence: GlyphId[],
): RunePuzzleSpec {
  return { kind: "rune", obelisk: { x: 0, z: 4 }, pads, sequence };
}

function harassEncounter(
  batches: { portal: number; atTick: number; enemies: EnemyCounts }[] = [],
  maxActive = 6,
): PuzzleHarassEncounterSpec {
  return { kind: "puzzle_harass", maxActive, batches };
}

function makeRoom(options: {
  players: { id: number; x: number; z: number; status?: "up" | "downed" | "out" }[];
  pads: { x: number; z: number; glyph: GlyphId }[];
  sequence: GlyphId[];
  encounter?: PuzzleHarassEncounterSpec;
  portals?: { x: number; z: number }[];
  staticCircles?: StaticCircle[];
  boons?: Record<string, number>;
}): RoomState {
  const spawns = options.players.map((p) => ({ x: p.x, z: p.z }));
  while (spawns.length < 4) spawns.push({ x: 6, z: -5 });
  const layout = customLayout(spawns, options.portals, options.staticCircles);
  let state = createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "puzzle_rune",
    depth: 1,
    layout,
    encounter: options.encounter ?? harassEncounter(),
    puzzle: runePuzzle(options.pads, options.sequence),
    players: options.players.map((p) => ({
      id: p.id,
      status: p.status ?? "up",
      ...(p.status === "downed" || p.status === "out" ? { hp: 0 } : {}),
    })),
    ...(options.boons ? { boons: options.boons } : {}),
  });
  for (let i = 0; i < 40; i += 1) state = stepRoom(state, new Map()).state;
  return state;
}

function advance(
  state: RoomState,
  inputs: ReadonlyMap<number, InputFrame> = new Map(),
): RoomStepResult {
  return stepRoom(state, inputs);
}

function withPlayerPosition(state: RoomState, id: number, x: number, z: number): RoomState {
  return {
    ...state,
    players: state.players.map((p): RoomPlayerState => {
      if (p.id !== id) return p;
      return {
        ...p,
        actor: { ...p.actor, x, z },
        sim: { ...p.sim, x, z },
      };
    }),
  };
}

describe("Rune Relay room state", () => {
  it("initializes pads, sequence, and objective visibility from the rune puzzle spec", () => {
    const pads = [
      { x: -4, z: 0, glyph: "moon" as const },
      { x: 0, z: 0, glyph: "leaf" as const },
      { x: 4, z: 0, glyph: "eye" as const },
    ];
    const state = makeRoom({
      players: [{ id: 1, x: -4, z: 0 }],
      pads,
      sequence: ["leaf", "moon"],
    });
    expect(state.phase).toBe("active");
    expect(state.roomType).toBe("puzzle_rune");
    expect(runeOf(state)).toMatchObject({
      kind: "rune",
      sequence: ["leaf", "moon"],
      activeIndex: 0,
      solved: false,
    });
    expect(runeOf(state).pads).toEqual([
      { x: -4, z: 0, glyph: "moon", lit: false, occupancyTicks: 0 },
      { x: 0, z: 0, glyph: "leaf", lit: false, occupancyTicks: 0 },
      { x: 4, z: 0, glyph: "eye", lit: false, occupancyTicks: 0 },
    ]);
    expect(getRoomObjective(state)).toEqual({
      kind: "rune",
      seq: ["leaf", "moon"],
      activeIndex: 0,
      solved: false,
      pads: [
        { x: -4, z: 0, glyph: "moon", lit: false, occupancyTicks: 0 },
        { x: 0, z: 0, glyph: "leaf", lit: false, occupancyTicks: 0 },
        { x: 4, z: 0, glyph: "eye", lit: false, occupancyTicks: 0 },
      ],
    });
  });

  it("fills pad occupancy over 12 standing ticks, completes once, and lit pads ignore occupancy", () => {
    const pads = [{ x: -4, z: 0, glyph: "moon" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -4, z: 0 }],
      pads,
      sequence: ["moon", "leaf"],
    });
    for (let i = 1; i <= 11; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(result.events).toEqual([]);
      expect(runeOf(state).pads[0]?.occupancyTicks).toBe(i);
      expect(runeOf(state).pads[0]?.lit).toBe(false);
      expect(runeOf(state).activeIndex).toBe(0);
    }
    const complete = advance(state);
    state = complete.state;
    expect(complete.events).toEqual([{ type: "rune_pad_complete", padIndex: 0, glyph: "moon" }]);
    expect(runeOf(state).pads[0]).toMatchObject({
      lit: true,
      occupancyTicks: 0,
    });
    expect(runeOf(state).activeIndex).toBe(1);
    expect(runeOf(state).solved).toBe(false);
    expect(getRoomObjective(state)).toMatchObject({
      kind: "rune",
      activeIndex: 1,
      solved: false,
    });
    // Staying on the lit pad does nothing further.
    for (let i = 0; i < 20; i += 1) {
      const result = advance(state);
      state = result.state;
      expect(result.events).toEqual([]);
      expect(runeOf(state).pads[0]).toMatchObject({ lit: true, occupancyTicks: 0 });
      expect(runeOf(state).activeIndex).toBe(1);
    }
  });

  it("solves when pads complete in sequence order on the same tick, then clears the room", () => {
    const pads = [
      { x: -4, z: 0, glyph: "moon" as const },
      { x: 0, z: 0, glyph: "leaf" as const },
      { x: 4, z: 0, glyph: "eye" as const },
    ];
    let state = makeRoom({
      players: [
        { id: 1, x: -4, z: 0 },
        { id: 2, x: 0, z: 0 },
        { id: 3, x: 4, z: 0 },
      ],
      pads,
      sequence: ["moon", "leaf", "eye"],
      boons: { second_helpings: 1 },
    });
    const events = [];
    for (let i = 0; i < 12; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    expect(events).toEqual([
      { type: "rune_pad_complete", padIndex: 0, glyph: "moon" },
      { type: "rune_pad_complete", padIndex: 1, glyph: "leaf" },
      { type: "rune_pad_complete", padIndex: 2, glyph: "eye" },
      { type: "rune_solved", padsLit: 3 },
      { type: "room_clear", roomType: "puzzle_rune", tick: state.tick - 1 },
    ]);
    expect(state.phase).toBe("cleared");
    expect(runeOf(state).solved).toBe(true);
    expect(runeOf(state).activeIndex).toBe(3);
    expect(runeOf(state).pads.every((pad) => pad.lit)).toBe(true);
    expect(state.enemies).toEqual([]);
    expect(state.pendingSpawns).toEqual([]);
    expect(state.projectiles).toEqual([]);
    expect(getRoomObjective(state)).toMatchObject({ kind: "rune", solved: true });
    // Room-clear recovery applied (Second Helpings I: 22% heal; standing players are full).
    expect(state.players.every((p) => p.actor.hp === 100)).toBe(true);
    for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) state = advance(state).state;
    expect(state.done).toBe(true);
  });

  it("advances on a correct pad and resets/unlights everything on a later wrong pad in the same tick", () => {
    const pads = [
      { x: -4, z: 0, glyph: "moon" as const },
      { x: 0, z: 0, glyph: "leaf" as const },
      { x: 4, z: 0, glyph: "key" as const },
    ];
    let state = makeRoom({
      players: [
        { id: 1, x: -4, z: 0 },
        { id: 2, x: 0, z: 0 },
      ],
      pads,
      sequence: ["moon", "key"],
    });
    const events = [];
    for (let i = 0; i < 12; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    expect(events.filter((e) => e.type === "rune_pad_complete")).toEqual([
      { type: "rune_pad_complete", padIndex: 0, glyph: "moon" },
      { type: "rune_pad_complete", padIndex: 1, glyph: "leaf" },
    ]);
    expect(events.filter((e) => e.type === "rune_error")).toEqual([
      { type: "rune_error", padIndex: 1, glyph: "leaf" },
    ]);
    expect(events.some((e) => e.type === "rune_solved")).toBe(false);
    expect(state.phase).toBe("active");
    expect(runeOf(state)).toMatchObject({ activeIndex: 0, solved: false });
    expect(runeOf(state).pads.every((pad) => !pad.lit)).toBe(true);
  });

  it("emits a single rune_error on a wrong pad and does not retrigger every tick", () => {
    const pads = [{ x: -4, z: 0, glyph: "leaf" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -4, z: 0 }],
      pads,
      sequence: ["moon", "key"],
    });
    let errors = 0;
    for (let i = 0; i < 30; i += 1) {
      const result = advance(state);
      state = result.state;
      errors += result.events.filter((e) => e.type === "rune_error").length;
      if (i === 12) expect(runeOf(state).pads[0]?.occupancyTicks).toBe(1);
    }
    // Wrong pad completed at ticks 12 and 24 (two 12-tick channels while standing still).
    expect(errors).toBe(2);
    expect(runeOf(state).activeIndex).toBe(0);
    expect(runeOf(state).pads[0]?.lit).toBe(false);
  });

  it("resets occupancy when everyone leaves the pad", () => {
    const pads = [{ x: -4, z: 0, glyph: "moon" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -4, z: 0 }],
      pads,
      sequence: ["moon"],
    });
    for (let i = 0; i < 6; i += 1) state = advance(state).state;
    expect(runeOf(state).pads[0]?.occupancyTicks).toBe(6);
    state = withPlayerPosition(state, 1, -3, 0);
    state = advance(state).state;
    expect(runeOf(state).pads[0]?.occupancyTicks).toBe(0);
    state = withPlayerPosition(state, 1, -4, 0);
    for (let i = 0; i < 11; i += 1) state = advance(state).state;
    expect(runeOf(state).pads[0]?.occupancyTicks).toBe(11);
    expect(runeOf(state).pads[0]?.lit).toBe(false);
    const done = advance(state);
    state = done.state;
    expect(done.events.some((e) => e.type === "rune_solved")).toBe(true);
    expect(state.phase).toBe("cleared");
  });

  it("ignores downed/out players and does not stack occupancy from multiple standing players", () => {
    const pads = [
      { x: -4, z: 0, glyph: "moon" as const },
      { x: 0, z: 0, glyph: "leaf" as const },
    ];
    let downedOnPad = makeRoom({
      players: [
        { id: 1, x: -4, z: 0 },
        { id: 2, x: -4, z: 0, status: "downed" },
        { id: 3, x: -4, z: 0, status: "out" },
      ],
      pads,
      sequence: ["moon"],
    });
    for (let i = 0; i < 12; i += 1) downedOnPad = advance(downedOnPad).state;
    // Player 1 is standing on the pad so it completes; players 2/3 add nothing (no speedup).
    expect(runeOf(downedOnPad).pads[0]?.lit).toBe(true);
    expect(downedOnPad.phase).toBe("cleared");

    let onlyDowned = makeRoom({
      players: [
        { id: 1, x: 5, z: 4 },
        { id: 2, x: -4, z: 0, status: "downed" },
        { id: 3, x: 0, z: 0, status: "out" },
      ],
      pads,
      sequence: ["moon"],
    });
    for (let i = 0; i < 15; i += 1) {
      onlyDowned = advance(onlyDowned).state;
      expect(runeOf(onlyDowned).pads[0]?.occupancyTicks).toBe(0);
    }
    expect(runeOf(onlyDowned).pads[0]?.lit).toBe(false);

    let twoStanding = makeRoom({
      players: [
        { id: 1, x: -4, z: 0 },
        { id: 2, x: -4, z: 0 },
      ],
      pads,
      sequence: ["moon"],
    });
    for (let i = 1; i <= 11; i += 1) {
      twoStanding = advance(twoStanding).state;
      expect(runeOf(twoStanding).pads[0]?.occupancyTicks).toBe(i);
    }
    twoStanding = advance(twoStanding).state;
    expect(runeOf(twoStanding).pads[0]?.lit).toBe(true);
  });

  it("clears active enemies and pending harassment when solved (poof) and credits no kills", () => {
    const pads = [{ x: -5, z: 0, glyph: "moon" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -3, z: 0 }],
      pads,
      sequence: ["moon"],
      encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
    });
    for (let i = 0; i < 30; i += 1) state = advance(state).state;
    expect(state.enemies).toHaveLength(1);
    state = withPlayerPosition(state, 1, -5, 0);
    const events = [];
    for (let i = 0; i < 12; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    expect(events.some((e) => e.type === "rune_solved")).toBe(true);
    expect(events.some((e) => e.type === "room_clear")).toBe(true);
    expect(state.phase).toBe("cleared");
    expect(state.enemies).toEqual([]);
    expect(state.pendingSpawns).toEqual([]);
    expect(state.projectiles).toEqual([]);
    expect(state.stats.team.kills).toBe(0);
    expect(events.some((e) => e.type === "kill")).toBe(false);
  });

  it("caps active puzzle-harassment enemies at maxActive (6) and keeps spawns pending", () => {
    const pads = [{ x: -5, z: 0, glyph: "moon" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -3, z: 0 }],
      pads,
      sequence: ["moon"],
      encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ skitter: 8 }) }], 2),
    });
    const events = [];
    for (let i = 0; i < 30; i += 1) {
      const result = advance(state);
      events.push(...result.events);
      state = result.state;
    }
    expect(events).toContainEqual({
      type: "spawn_telegraph",
      portal: 0,
      x: 0,
      z: -5,
      endTick: 24,
      count: 8,
    });
    expect(state.enemies.length).toBeLessThanOrEqual(2);
    expect(state.enemies).toHaveLength(2);
    expect(state.pendingSpawns).toHaveLength(1);
    expect(state.pendingSpawns[0]?.enemies.skitter).toBe(6);
    for (let i = 0; i < 15; i += 1) state = advance(state).state;
    expect(state.enemies).toHaveLength(2);
    expect(state.pendingSpawns[0]?.enemies.skitter).toBe(6);
    expect(events.filter((e) => e.type === "spawn")).toHaveLength(2);
  });

  it("fails with wipe when all players are downed/out (only fail condition for rune rooms)", () => {
    const pads = [{ x: -4, z: 0, glyph: "moon" as const }];
    let state = makeRoom({
      players: [{ id: 1, x: -4, z: 0, status: "downed" }],
      pads,
      sequence: ["moon"],
    });
    const result = advance(state);
    state = result.state;
    expect(state.phase).toBe("failed");
    expect(state.failureReason).toBe("wipe");
    expect(result.events.some((e) => e.type === "rune_solved")).toBe(false);
    expect(result.events).toContainEqual(
      expect.objectContaining({ type: "room_failed", reason: "wipe" }),
    );
  });

  it("validates puzzle room setup inputs", () => {
    const layout = customLayout([
      { x: -4, z: 0 },
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 6, z: 0 },
    ]);
    const base = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "puzzle_rune" as const,
      depth: 1,
      layout,
      encounter: harassEncounter(),
      puzzle: runePuzzle([{ x: -4, z: 0, glyph: "moon" }], ["moon"]),
      players: [{ id: 1 }],
    };
    const { puzzle: _puzzle, ...withoutPuzzle } = base;
    expect(() => createRoomState(withoutPuzzle)).toThrow(RangeError);
    expect(() =>
      createRoomState({
        ...base,
        puzzle: { kind: "ember", brazier: { x: 0, z: 0 }, sockets: [], embers: [] },
      }),
    ).toThrow(RangeError);
    expect(() =>
      createRoomState({ ...base, encounter: { kind: "defend", durationTicks: 10, batches: [] } }),
    ).toThrow(RangeError);
    expect(() =>
      createRoomState({
        ...base,
        encounter: harassEncounter([{ portal: 4, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
      }),
    ).toThrow(RangeError);
  });
});

describe("generated Rune Relay integration", () => {
  it("creates a rune room from generated layout/puzzle/encounter specs and runs active ticks", () => {
    const layoutResult = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_rune",
      depth: 2,
      playerCount: 4,
    });
    expect(layoutResult.fallbackUsed).toBe(false);
    expect(layoutResult.puzzle?.kind).toBe("rune");
    const puzzle = layoutResult.puzzle;
    if (puzzle?.kind !== "rune") throw new Error("expected rune puzzle");
    const encounter = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_harass",
      depth: 2,
      playerCount: 4,
      portalCount: layoutResult.layout.portals.length,
    });
    let state = createRoomState({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      roomType: "puzzle_rune",
      depth: 2,
      layout: layoutResult.layout,
      encounter,
      puzzle,
      players: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    });
    expect(runeOf(state).pads).toHaveLength(5);
    expect(runeOf(state).sequence).toHaveLength(4);
    for (let i = 0; i < 40; i += 1) state = advance(state).state;
    expect(state.phase).toBe("active");
    const objective = getRoomObjective(state);
    expect(objective.kind).toBe("rune");
    if (objective.kind === "rune") {
      expect(objective.seq).toHaveLength(4);
      expect(objective.pads).toHaveLength(5);
    }
    // Run until just before the first harassment spawn (telegraph 60, spawn 84).
    for (let i = 0; i < 70; i += 1) state = advance(state).state;
    expect(state.phase).toBe("active");
    expect(state.enemies).toHaveLength(0);
    expect(state.pendingSpawns).toHaveLength(1);
  });
});
