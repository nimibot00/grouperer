import type { GlyphId, InputFrame } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  EmberPuzzleSpec,
  EmberRoomState,
  EmberSocketSpec,
  EnemyCounts,
  LayoutSpec,
  PuzzleHarassEncounterSpec,
  RoomPlayerState,
  RoomState,
  RoomStepResult,
  StaticCircle,
} from "../src/index.js";
import {
  createRoomState,
  EMBER_PICKUP_LOCK_TICKS,
  EMBER_ROLL_TICKS,
  EMBER_START_RIM_RADIUS,
  generateEncounterSpec,
  generateRoomLayout,
  getRoomObjective,
  neutralInput,
  ROOM_CLEARED_TICKS,
  stepRoom,
} from "../src/index.js";

function counts(patch: Partial<EnemyCounts> = {}): EnemyCounts {
  return { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0, ...patch };
}

function frame(patch: Partial<InputFrame> = {}): InputFrame {
  return { ...neutralInput(patch.viewTick ?? 0), ...patch };
}

function emberOf(state: RoomState): EmberRoomState {
  if (state.puzzle?.kind !== "ember") throw new Error("expected ember puzzle");
  return state.puzzle;
}

function customLayout(options: {
  halfW?: number;
  halfD?: number;
  spawns: { x: number; z: number }[];
  portals?: { x: number; z: number }[];
  staticCircles?: StaticCircle[];
}): LayoutSpec {
  const spawns = [...options.spawns];
  while (spawns.length < 4) spawns.push({ x: 7, z: -5 });
  return {
    archetype: "open",
    halfW: options.halfW ?? 8,
    halfD: options.halfD ?? 6,
    staticCircles: options.staticCircles ?? [],
    playerSpawns: spawns,
    portals: options.portals ?? [{ x: 0, z: -5 }],
  };
}

function harassEncounter(
  batches: { portal: number; atTick: number; enemies: EnemyCounts }[] = [],
): PuzzleHarassEncounterSpec {
  return { kind: "puzzle_harass", maxActive: 6, batches };
}

function makeEmberRoom(options: {
  players: { id: number; x: number; z: number; status?: "up" | "downed" | "out"; hp?: number }[];
  sockets: EmberSocketSpec[];
  brazier?: { x: number; z: number };
  halfW?: number;
  halfD?: number;
  portals?: { x: number; z: number }[];
  staticCircles?: StaticCircle[];
  encounter?: PuzzleHarassEncounterSpec;
  boons?: Record<string, number>;
}): RoomState {
  const brazier = options.brazier ?? { x: 0, z: 0 };
  const emberSpec: EmberPuzzleSpec = {
    kind: "ember",
    brazier,
    sockets: options.sockets,
    embers: options.sockets.map((socket, index) => ({
      id: index,
      socketId: socket.id,
      glyph: socket.glyph,
    })),
  };
  const layout = customLayout({
    spawns: options.players.map((p) => ({ x: p.x, z: p.z })),
    ...(options.halfW !== undefined ? { halfW: options.halfW } : {}),
    ...(options.halfD !== undefined ? { halfD: options.halfD } : {}),
    ...(options.portals !== undefined ? { portals: options.portals } : {}),
    ...(options.staticCircles !== undefined ? { staticCircles: options.staticCircles } : {}),
  });
  let state = createRoomState({
    runSeed: "K7M2QX",
    nodeId: "n1-0",
    roomType: "puzzle_ember",
    depth: 1,
    layout,
    encounter: options.encounter ?? harassEncounter(),
    puzzle: emberSpec,
    players: options.players.map((p) => ({
      id: p.id,
      status: p.status ?? "up",
      ...(p.hp !== undefined ? { hp: p.hp } : {}),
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

function withEmberPos(state: RoomState, emberId: number, x: number, z: number): RoomState {
  const emberState = emberOf(state);
  return {
    ...state,
    puzzle: {
      ...emberState,
      embers: emberState.embers.map((ember) => (ember.id === emberId ? { ...ember, x, z } : ember)),
    },
  };
}

describe("Ember Delivery room state", () => {
  it("initializes 2/3 embers on the brazier rim, matching sockets, and visible objective", () => {
    const sockets: EmberSocketSpec[] = [
      { id: 0, x: -4, z: 3, glyph: "moon" },
      { id: 1, x: 4, z: 3, glyph: "leaf" },
    ];
    const state = makeEmberRoom({
      players: [{ id: 1, x: -3, z: 0 }],
      sockets,
      brazier: { x: 1, z: -1 },
    });
    expect(state.phase).toBe("active");
    expect(state.roomType).toBe("puzzle_ember");
    const emberState = emberOf(state);
    expect(emberState.solved).toBe(false);
    expect(emberState.sockets).toEqual([
      { id: 0, x: -4, z: 3, glyph: "moon", delivered: false },
      { id: 1, x: 4, z: 3, glyph: "leaf", delivered: false },
    ]);
    expect(emberState.embers).toHaveLength(2);
    for (const ember of emberState.embers) {
      expect(ember.carrierId).toBeNull();
      expect(ember.pickupLockTicks).toBe(0);
      expect(ember.rollTicksRemaining).toBe(0);
      const dist = Math.hypot(ember.x - 1, ember.z + 1);
      expect(dist).toBeCloseTo(EMBER_START_RIM_RADIUS, 10);
    }
    expect(emberState.embers.map((e) => e.socketId)).toEqual([0, 1]);
    expect(getRoomObjective(state)).toEqual({
      kind: "ember",
      solved: false,
      sockets: [
        { id: 0, x: -4, z: 3, glyph: "moon", delivered: false },
        { id: 1, x: 4, z: 3, glyph: "leaf", delivered: false },
      ],
      embers: emberState.embers.map((ember) => ({
        id: ember.id,
        x: ember.x,
        z: ember.z,
        carrierId: -1,
        socketId: ember.socketId,
        glyph: ember.glyph,
        pickupLockTicks: 0,
        rollTicksRemaining: 0,
      })),
    });
  });

  it("picks up an ember within 1.4 u, slows the carrier ×0.85, blocks fire, allows dash", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: 0, z: -1.9 }],
      sockets: [
        { id: 0, x: -6, z: 4, glyph: "moon" },
        { id: 1, x: 6, z: 4, glyph: "leaf" },
      ],
    });
    const first = emberOf(state).embers[0];
    if (!first) throw new Error("missing ember");
    // Ember 0 starts at (0, -0.55); spawn is 1.35 u away -> within pickup range.
    const pickup = advance(state, new Map([[1, frame({ interact: true })]]));
    state = pickup.state;
    expect(pickup.events).toEqual([
      { type: "ember_pickup", emberId: 0, playerId: 1, x: 0, z: -1.9 },
    ]);
    expect(emberOf(state).embers[0]?.carrierId).toBe(1);
    const objective = getRoomObjective(state);
    expect(objective).toMatchObject({ kind: "ember" });
    if (objective.kind === "ember") {
      expect(objective.embers.find((e) => e.id === 0)?.carrierId).toBe(1);
    }

    // Carrier moves at 5.2 * 0.85 * 0.05 = 0.221 u/tick and cannot fire.
    const moveStep = advance(state, new Map([[1, frame({ moveX: 1, fire: true })]]));
    state = moveStep.state;
    expect(state.players[0]?.actor.x).toBeCloseTo(0.221, 10);
    expect(moveStep.events.some((e) => e.type === "beam")).toBe(false);
    // Carried ember follows the carrier.
    expect(emberOf(state).embers[0]?.x).toBeCloseTo(0.221, 10);
    expect(emberOf(state).embers[0]?.z).toBeCloseTo(-1.9, 10);

    // Dash is allowed while carrying and moves at dash speed (14.4 * 0.05 = 0.72).
    const beforeDash = state.players[0]?.actor.x ?? 0;
    const dashStep = advance(state, new Map([[1, frame({ moveX: 1, dash: true })]]));
    state = dashStep.state;
    expect(dashStep.events.some((e) => e.type === "dash" && e.playerId === 1)).toBe(true);
    expect(state.players[0]?.actor.x).toBeCloseTo(beforeDash + 0.72, 10);
  });

  it("does not pick up when outside 1.4 u or when the ember is pickup-locked", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: 0, z: -2.05 }],
      sockets: [
        { id: 0, x: -6, z: 4, glyph: "moon" },
        { id: 1, x: 6, z: 4, glyph: "leaf" },
      ],
    });
    // Ember at (0,-0.55), distance 1.5 > 1.4.
    const tooFar = advance(state, new Map([[1, frame({ interact: true })]]));
    state = tooFar.state;
    expect(tooFar.events.some((e) => e.type === "ember_pickup")).toBe(false);
    expect(emberOf(state).embers[0]?.carrierId).toBeNull();

    const emberState = emberOf(state);
    state = {
      ...state,
      puzzle: {
        ...emberState,
        embers: emberState.embers.map((e) =>
          e.id === 0 ? { ...e, pickupLockTicks: 3 } : { ...e, x: 5, z: 4 },
        ),
      },
    };
    state = withPlayerPosition(state, 1, 0, -0.55);
    for (let i = 0; i < 2; i += 1) {
      const result = advance(state, new Map([[1, frame({ interact: true })]]));
      state = result.state;
      expect(result.events.some((e) => e.type === "ember_pickup")).toBe(false);
    }
    expect(emberOf(state).embers[0]?.pickupLockTicks).toBe(1);
    const picked = advance(state, new Map([[1, frame({ interact: true })]]));
    expect(picked.events.some((e) => e.type === "ember_pickup")).toBe(true);
    expect(emberOf(picked.state).embers[0]?.carrierId).toBe(1);
    expect(emberOf(picked.state).embers[0]?.pickupLockTicks).toBe(0);
  });

  it("deposits only at the matching socket, rejects wrong sockets, and respects interact priority", () => {
    let state = makeEmberRoom({
      players: [
        { id: 1, x: 2.5, z: 0 },
        { id: 2, x: 3.5, z: 0, status: "downed" },
      ],
      sockets: [
        { id: 0, x: 2.4, z: 0, glyph: "moon" },
        { id: 1, x: -2.4, z: 0, glyph: "leaf" },
      ],
    });
    // Give player 1 ember 0; place ember 1 near player 1 to test deposit-before-pickup.
    state = withPlayerPosition(state, 1, 2.5, 0);
    const emberState = emberOf(state);
    state = {
      ...state,
      puzzle: {
        ...emberState,
        embers: emberState.embers.map((ember) =>
          ember.id === 0 ? { ...ember, carrierId: 1, x: 2.5, z: 0 } : { ...ember, x: 2.5, z: 0.5 },
        ),
      },
    };
    // Player is within 1.6 of matching socket 0, within 2.2 of downed ally 2, and near ember 1.
    const result = advance(state, new Map([[1, frame({ interact: true })]]));
    state = result.state;
    expect(result.events).toContainEqual({
      type: "ember_deposit",
      emberId: 0,
      socketId: 0,
      playerId: 1,
      x: 2.4,
      z: 0,
    });
    expect(result.events.some((e) => e.type === "ember_pickup")).toBe(false);
    expect(result.events.some((e) => e.type === "revive_complete")).toBe(false);
    expect(state.reviveProgress[2] ?? 0).toBe(0);
    expect(emberOf(state).sockets.find((s) => s.id === 0)?.delivered).toBe(true);
    expect(emberOf(state).embers.map((e) => e.id)).toEqual([1]);
    expect(emberOf(state).embers[0]?.carrierId).toBeNull();

    // Next tick: revive (downed ally within 2.2) takes priority over picking up ember 1.
    const revivePriority = advance(state, new Map([[1, frame({ interact: true })]]));
    expect(revivePriority.events.some((e) => e.type === "ember_pickup")).toBe(false);
    expect(revivePriority.state.reviveProgress[2]).toBe(1);
    expect(emberOf(revivePriority.state).embers[0]?.carrierId).toBeNull();

    // Move away from the downed ally while remaining near ember 1; pickup happens.
    state = withPlayerPosition(revivePriority.state, 1, 2.5, 0.3);
    state = withPlayerPosition(state, 2, 7.5, 5.5);
    const pickup = advance(state, new Map([[1, frame({ interact: true })]]));
    expect(pickup.events).toContainEqual({
      type: "ember_pickup",
      emberId: 1,
      playerId: 1,
      x: 2.5,
      z: 0.3,
    });

    // Wrong socket: player carrying ember 1 near socket 0 (already delivered) is rejected.
    let wrong = makeEmberRoom({
      players: [{ id: 1, x: 2.5, z: 0 }],
      sockets: [
        { id: 0, x: 2.4, z: 0, glyph: "moon" },
        { id: 1, x: -2.4, z: 0, glyph: "leaf" },
      ],
    });
    const wrongEmberState = emberOf(wrong);
    wrong = {
      ...wrong,
      puzzle: {
        ...wrongEmberState,
        embers: wrongEmberState.embers.map((ember) =>
          ember.id === 1 ? { ...ember, carrierId: 1, x: 2.5, z: 0 } : ember,
        ),
      },
    };
    const rejected = advance(wrong, new Map([[1, frame({ interact: true })]]));
    wrong = rejected.state;
    expect(rejected.events).toEqual([
      {
        type: "ember_wrong_socket",
        emberId: 1,
        socketId: 0,
        playerId: 1,
        x: 2.4,
        z: 0,
      },
    ]);
    expect(emberOf(wrong).sockets.find((s) => s.id === 0)?.delivered).toBe(false);
    expect(emberOf(wrong).embers.find((e) => e.id === 1)?.carrierId).toBe(1);
  });

  it("allows a carrier to revive an ally and complete the revive", () => {
    let state = makeEmberRoom({
      players: [
        { id: 1, x: -5, z: 0 },
        { id: 2, x: -4.5, z: 0, status: "downed" },
      ],
      sockets: [
        { id: 0, x: 5, z: 4, glyph: "moon" },
        { id: 1, x: 5, z: -4, glyph: "leaf" },
      ],
    });
    const emberState = emberOf(state);
    state = {
      ...state,
      puzzle: {
        ...emberState,
        embers: emberState.embers.map((ember) =>
          ember.id === 0 ? { ...ember, carrierId: 1, x: -5, z: 0 } : ember,
        ),
      },
    };
    const interact = new Map([[1, frame({ interact: true })]]);
    const events = [];
    for (let i = 0; i < 50; i += 1) {
      const result = advance(state, interact);
      events.push(...result.events);
      state = result.state;
    }
    expect(events.some((e) => e.type === "revive_complete")).toBe(true);
    expect(state.players.find((p) => p.id === 2)?.actor.status).toBe("up");
    expect(events.some((e) => e.type === "ember_pickup")).toBe(false);
    expect(emberOf(state).embers.find((e) => e.id === 0)?.carrierId).toBe(1);
  });

  it("drops the ember on positive damage, rolls 2.5 u over 7 ticks, locks pickup 12 ticks", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: -3, z: 0 }],
      sockets: [
        { id: 0, x: 6, z: 4, glyph: "moon" },
        { id: 1, x: 6, z: -4, glyph: "leaf" },
      ],
      halfW: 10,
      halfD: 6,
      portals: [{ x: -4, z: 0 }],
      encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
    });
    // Put ember 0 at the player's spawn so it can be picked up on active tick 0.
    state = withEmberPos(state, 0, -3, 0);
    // Hold interact continually: pickup, then later pickup attempts blocked by the drop lock.
    const hold = new Map([[1, frame({ interact: true })]]);
    const events: { tick: number; events: RoomStepResult["events"] }[] = [];
    for (let i = 0; i < 38; i += 1) {
      const tickBefore = state.activeTick;
      const result = advance(state, hold);
      events.push({ tick: tickBefore, events: result.events });
      state = result.state;
    }
    const pickups = events
      .filter((entry) => entry.events.some((e) => e.type === "ember_pickup"))
      .map((entry) => entry.tick);
    expect(pickups).toEqual([0]);
    const dropEntry = events.find((entry) => entry.events.some((e) => e.type === "ember_drop"));
    expect(dropEntry).toBeDefined();
    const dropTick = dropEntry?.tick ?? -1;
    const dropEvent = dropEntry?.events.find((e) => e.type === "ember_drop");
    expect(dropEvent).toMatchObject({ type: "ember_drop", emberId: 0, playerId: 1 });
    expect(events.some((entry) => entry.events.some((e) => e.type === "ember_roll"))).toBe(true);
    if (dropEvent?.type === "ember_drop") {
      expect(dropEvent.dirX).toBeCloseTo(1, 10);
      expect(dropEvent.dirZ).toBeCloseTo(0, 10);
      // 7 roll ticks × (2.5 / 7) = 2.5 u total.
      const finalEmber = emberOf(state).embers[0];
      expect(finalEmber?.x).toBeCloseTo(dropEvent.x + 2.5, 8);
      expect(finalEmber?.z).toBeCloseTo(dropEvent.z, 8);
      expect(finalEmber?.rollTicksRemaining).toBe(0);
      expect(finalEmber?.carrierId).toBeNull();
    }
    expect(EMBER_ROLL_TICKS).toBe(7);
    expect(EMBER_PICKUP_LOCK_TICKS).toBe(12);
    expect(state.players[0]?.actor.hp).toBe(92);
    expect(
      events.some(
        (entry) => entry.tick > dropTick && entry.events.some((e) => e.type === "ember_pickup"),
      ),
    ).toBe(false);
  });

  it("stops a rolling ember early at a static circle and at room bounds", () => {
    const makeDropRoom = (staticCircles: StaticCircle[], halfW: number) => {
      let state = makeEmberRoom({
        players: [{ id: 1, x: -3, z: 0 }],
        sockets: [
          { id: 0, x: 6, z: 4, glyph: "moon" },
          { id: 1, x: 6, z: -4, glyph: "leaf" },
        ],
        halfW,
        halfD: 6,
        portals: [{ x: -4, z: 0 }],
        staticCircles,
        encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
      });
      state = withEmberPos(state, 0, -3, 0);
      return state;
    };

    // Static circle at (-1, 0, r 0.3): expanded surface x = -1.3, reached before full 2.5 u.
    let state = makeDropRoom([{ x: -1, z: 0, r: 0.3, kind: "pillar" }], 10);
    state = advance(state, new Map([[1, frame({ interact: true })]])).state; // pickup
    let dropTick = -1;
    for (let i = 0; i < 50; i += 1) {
      const before = state.activeTick;
      const result = advance(state);
      state = result.state;
      if (result.events.some((e) => e.type === "ember_drop")) dropTick = before;
    }
    expect(dropTick).toBeGreaterThan(0);
    const stopped = emberOf(state).embers[0];
    expect(stopped?.x).toBeCloseTo(-1.3, 6);
    expect(stopped?.z).toBeCloseTo(0, 10);
    expect(stopped?.rollTicksRemaining).toBe(0);
    expect(stopped?.pickupLockTicks).toBe(0);

    // Bounds: drop near the east wall (halfW 4); ember clamps at x = 4 and stops early.
    let bounded = makeEmberRoom({
      players: [{ id: 1, x: 3.3, z: 0 }],
      sockets: [
        { id: 0, x: -6, z: 4, glyph: "moon" },
        { id: 1, x: -6, z: -4, glyph: "leaf" },
      ],
      halfW: 4,
      halfD: 4,
      portals: [{ x: 2.3, z: 0 }],
      encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
    });
    bounded = withEmberPos(bounded, 0, 3.3, 0);
    const hold = new Map([[1, frame({ interact: true })]]);
    const pickups: number[] = [];
    let firstDrop = -1;
    for (let i = 0; i < 44; i += 1) {
      const tickBefore = bounded.activeTick;
      const result = advance(bounded, hold);
      bounded = result.state;
      if (result.events.some((e) => e.type === "ember_pickup")) pickups.push(tickBefore);
      if (result.events.some((e) => e.type === "ember_drop")) firstDrop = tickBefore;
      // Not picked up while locked; stays within reach after hitting the wall.
      if (firstDrop >= 0 && tickBefore < firstDrop + 12) {
        expect(result.events.some((e) => e.type === "ember_pickup")).toBe(false);
      }
    }
    expect(firstDrop).toBeGreaterThan(0);
    expect(pickups).toEqual([0, firstDrop + 12]);
    expect(emberOf(bounded).embers[0]?.carrierId).toBe(1);
  });

  it("drops the ember when the carrier is downed", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: -3, z: 0, hp: 5 }],
      sockets: [
        { id: 0, x: 6, z: 4, glyph: "moon" },
        { id: 1, x: 6, z: -4, glyph: "leaf" },
      ],
      portals: [{ x: -4, z: 0 }],
      encounter: harassEncounter([{ portal: 0, atTick: 0, enemies: counts({ gloomling: 1 }) }]),
    });
    state = withEmberPos(state, 0, -3, 0);
    const events = [];
    let stateLocal = state;
    for (let i = 0; i < 32; i += 1) {
      const result = advance(
        stateLocal,
        i === 0 ? new Map([[1, frame({ interact: true })]]) : new Map(),
      );
      stateLocal = result.state;
      events.push(...result.events);
    }
    expect(events.some((e) => e.type === "ember_pickup")).toBe(true);
    expect(events.some((e) => e.type === "ember_drop")).toBe(true);
    expect(events.some((e) => e.type === "downed" && e.playerId === 1)).toBe(true);
    expect(stateLocal.players[0]?.actor.status).toBe("downed");
    expect(emberOf(stateLocal).embers[0]?.carrierId).toBeNull();
    expect(emberOf(stateLocal).embers[0]?.pickupLockTicks).toBeGreaterThan(0);
  });

  it("solves when all sockets are delivered, clears enemies/pending, and recovers players", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: -5, z: 0 }],
      sockets: [
        { id: 0, x: -4, z: 0, glyph: "moon" },
        { id: 1, x: 4, z: 0, glyph: "leaf" },
      ],
      boons: { second_helpings: 1 },
    });
    // Force player to carry ember 0 and be at matching socket 0.
    const emberState = emberOf(state);
    state = {
      ...state,
      puzzle: {
        ...emberState,
        embers: emberState.embers.map((ember) =>
          ember.id === 0 ? { ...ember, carrierId: 1, x: -5, z: 0 } : { ...ember, x: 0, z: 0 },
        ),
      },
    };
    state = withPlayerPosition(state, 1, -4.5, 0);
    const firstDeposit = advance(state, new Map([[1, frame({ interact: true })]]));
    state = firstDeposit.state;
    expect(firstDeposit.events).toEqual([
      {
        type: "ember_deposit",
        emberId: 0,
        socketId: 0,
        playerId: 1,
        x: -4,
        z: 0,
      },
    ]);
    expect(state.phase).toBe("active");
    expect(emberOf(state).solved).toBe(false);

    // Pick up ember 1 (teleported to player for the test) and deliver to socket 1.
    const emberState2 = emberOf(state);
    state = {
      ...state,
      puzzle: {
        ...emberState2,
        embers: emberState2.embers.map((ember) =>
          ember.id === 1 ? { ...ember, x: -4.5, z: 0 } : ember,
        ),
      },
    };
    const picked = advance(state, new Map([[1, frame({ interact: true })]]));
    state = picked.state;
    expect(picked.events.some((e) => e.type === "ember_pickup")).toBe(true);
    // Move carrier into socket 1 range.
    state = withPlayerPosition(state, 1, 4.2, 0);
    const solvedStep = advance(state, new Map([[1, frame({ interact: true })]]));
    state = solvedStep.state;
    expect(solvedStep.events).toContainEqual({
      type: "ember_deposit",
      emberId: 1,
      socketId: 1,
      playerId: 1,
      x: 4,
      z: 0,
    });
    expect(solvedStep.events.some((e) => e.type === "room_clear")).toBe(true);
    expect(state.phase).toBe("cleared");
    expect(emberOf(state).solved).toBe(true);
    expect(state.enemies).toEqual([]);
    expect(state.pendingSpawns).toEqual([]);
    expect(state.projectiles).toEqual([]);
    expect(state.stats.team.kills).toBe(0);
    expect(getRoomObjective(state)).toMatchObject({ kind: "ember", solved: true });
    for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) state = advance(state).state;
    expect(state.done).toBe(true);
  });

  it("fails with wipe when all players are downed/out and validates ember setup", () => {
    let state = makeEmberRoom({
      players: [{ id: 1, x: 0, z: 3, status: "downed" }],
      sockets: [
        { id: 0, x: -4, z: 0, glyph: "moon" },
        { id: 1, x: 4, z: 0, glyph: "leaf" },
      ],
    });
    const result = advance(state);
    state = result.state;
    expect(state.phase).toBe("failed");
    expect(state.failureReason).toBe("wipe");

    const layout = customLayout({ spawns: [{ x: 0, z: 0 }] });
    const base = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      roomType: "puzzle_ember" as const,
      depth: 1,
      layout,
      encounter: harassEncounter(),
      puzzle: {
        kind: "ember" as const,
        brazier: { x: 0, z: 0 },
        sockets: [{ id: 0, x: -4, z: 0, glyph: "moon" as GlyphId }],
        embers: [{ id: 0, socketId: 0, glyph: "moon" as GlyphId }],
      },
      players: [{ id: 1 }],
    };
    expect(() =>
      createRoomState({
        ...base,
        puzzle: {
          kind: "rune",
          obelisk: { x: 0, z: 0 },
          pads: [],
          sequence: [],
        },
      }),
    ).toThrow(RangeError);
    expect(() => createRoomState({ ...base, encounter: { kind: "attack", waves: [] } })).toThrow(
      RangeError,
    );
  });
});

describe("generated Ember Delivery integration", () => {
  it("creates an ember room from generated layout/puzzle/encounter specs", () => {
    const layoutResult = generateRoomLayout({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_ember",
      depth: 2,
      playerCount: 4,
    });
    expect(layoutResult.fallbackUsed).toBe(false);
    const puzzle = layoutResult.puzzle;
    if (puzzle?.kind !== "ember") throw new Error("expected ember puzzle");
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
      roomType: "puzzle_ember",
      depth: 2,
      layout: layoutResult.layout,
      encounter,
      puzzle,
      players: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    });
    expect(emberOf(state).sockets).toHaveLength(3);
    expect(emberOf(state).embers).toHaveLength(3);
    for (let i = 0; i < 40; i += 1) state = advance(state).state;
    expect(state.phase).toBe("active");
    const objective = getRoomObjective(state);
    expect(objective.kind).toBe("ember");
    if (objective.kind === "ember") {
      expect(objective.sockets).toHaveLength(3);
      expect(objective.embers).toHaveLength(3);
    }
    for (let i = 0; i < 70; i += 1) state = advance(state).state;
    expect(state.phase).toBe("active");
    expect(state.enemies).toHaveLength(0);
    expect(state.pendingSpawns).toHaveLength(1);
  });
});
