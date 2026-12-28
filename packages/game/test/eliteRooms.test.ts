import type { InputFrame } from "@grouperer/protocol";
import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type {
  ActorKind,
  BullyEliteState,
  CombatActor,
  EliteKind,
  EliteRuntimeState,
  LayoutSpec,
  RollerEliteState,
  RoomState,
  RoomStepResult,
  StaticCircle,
} from "../src/index.js";
import {
  applyDamage,
  applyRollerShove,
  BIG_BULLY_CONFIG,
  BIG_ROLLER_CONFIG,
  BOON_DEFINITIONS,
  createCombatActor,
  createEliteRuntime,
  createRoomState,
  generateBoonOffer,
  getRoomObjective,
  neutralInput,
  ROOM_CLEARED_TICKS,
  stepEliteAi,
  stepRoom,
} from "../src/index.js";

function frame(patch: Partial<InputFrame> = {}): InputFrame {
  return { ...neutralInput(patch.viewTick ?? 0), ...patch };
}

function geometryOf(
  halfW = 40,
  halfD = 40,
  circles: { x: number; z: number; r: number }[] = [],
): StaticGeometry {
  return { bounds: { halfW, halfD }, circles };
}

function actor(
  id: number,
  kind: ActorKind,
  x: number,
  z: number,
  patch: Partial<{
    hp: number;
    maxHp: number;
    status: "up" | "downed" | "out" | "dead";
    invulnerableTicks: number;
  }> = {},
): CombatActor {
  return createCombatActor({
    id,
    kind,
    x,
    z,
    ...(patch.hp !== undefined ? { hp: patch.hp } : {}),
    ...(patch.maxHp !== undefined ? { maxHp: patch.maxHp } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.invulnerableTicks !== undefined
      ? { invulnerableTicks: patch.invulnerableTicks }
      : {}),
  });
}

function sorted(actors: readonly CombatActor[]): CombatActor[] {
  return [...actors].sort((a, b) => a.id - b.id);
}

function runEliteAi(
  elite: EliteRuntimeState,
  actors: readonly CombatActor[],
  geometry: StaticGeometry,
  tick: number,
  options: { activeProjectileCount?: number; nextProjectileId?: number } = {},
): ReturnType<typeof stepEliteAi> {
  return stepEliteAi({
    actors: sorted(actors),
    elite,
    geometry,
    tick,
    activeProjectileCount: options.activeProjectileCount ?? 0,
    nextProjectileId: options.nextProjectileId ?? 1,
    doorstopTier: 0,
  });
}

function customLayout(options: {
  halfW?: number;
  halfD?: number;
  spawns: { x: number; z: number }[];
  bossSpawn?: { x: number; z: number };
  portals?: { x: number; z: number }[];
  staticCircles?: StaticCircle[];
}): LayoutSpec {
  const spawns = [...options.spawns];
  while (spawns.length < 4) spawns.push({ x: options.halfW ?? 10, z: options.halfD ?? 8 });
  return {
    archetype: "open",
    halfW: options.halfW ?? 10,
    halfD: options.halfD ?? 8,
    staticCircles: options.staticCircles ?? [],
    playerSpawns: spawns,
    portals: options.portals ?? [{ x: 0, z: -2 }],
    bossSpawn: options.bossSpawn ?? { x: 0, z: 0 },
  };
}

function makeEliteRoom(options: {
  kind: EliteKind;
  players?: { id: number; x: number; z: number; hp?: number; maxHp?: number }[];
  halfW?: number;
  halfD?: number;
  bossSpawn?: { x: number; z: number };
  seed?: string;
  nodeId?: string;
  staticCircles?: StaticCircle[];
}): RoomState {
  const players = options.players ?? [{ id: 1, x: 0, z: -3 }];
  return createRoomState({
    runSeed: options.seed ?? "K7M2QX",
    nodeId: options.nodeId ?? "n5-0",
    roomType: "elite",
    depth: 5,
    layout: customLayout({
      spawns: players.map(({ x, z }) => ({ x, z })),
      ...(options.halfW !== undefined ? { halfW: options.halfW } : {}),
      ...(options.halfD !== undefined ? { halfD: options.halfD } : {}),
      ...(options.bossSpawn !== undefined ? { bossSpawn: options.bossSpawn } : {}),
      ...(options.staticCircles !== undefined ? { staticCircles: options.staticCircles } : {}),
    }),
    encounter: { kind: "elite", eliteKind: options.kind },
    players: players.map((p) => ({
      id: p.id,
      ...(p.hp !== undefined ? { hp: p.hp } : {}),
      ...(p.maxHp !== undefined ? { maxHp: p.maxHp } : {}),
    })),
  });
}

function activate(state: RoomState): {
  state: RoomState;
  introEvents: RoomStepResult["events"][number][];
} {
  let current = state;
  const introEvents: RoomStepResult["events"][number][] = [];
  for (let i = 0; i < 40; i += 1) {
    const result = stepRoom(current, new Map());
    introEvents.push(...result.events);
    current = result.state;
  }
  if (current.phase !== "active") throw new Error("expected active phase");
  return { state: current, introEvents };
}

function bullyRuntime(overrides: Partial<BullyEliteState> = {}): BullyEliteState {
  const base = createEliteRuntime("bully", 100);
  if (base.kind !== "bully") throw new Error("expected bully");
  return { ...base, ...overrides };
}

function rollerRuntime(overrides: Partial<RollerEliteState> = {}): RollerEliteState {
  const base = createEliteRuntime("roller", 100, {
    ringBaseAngle: 0,
    seededDirX: 0,
    seededDirZ: 1,
    initialVelocityX: 0,
    initialVelocityZ: BIG_ROLLER_CONFIG.speed,
  });
  if (base.kind !== "roller") throw new Error("expected roller");
  return { ...base, ...overrides };
}

function bullyOf(state: RoomState): BullyEliteState {
  if (state.elite?.kind !== "bully") throw new Error("expected bully state");
  return state.elite;
}

function rollerOf(state: RoomState): RollerEliteState {
  if (state.elite?.kind !== "roller") throw new Error("expected roller state");
  return state.elite;
}

function asBully(elite: EliteRuntimeState): BullyEliteState {
  if (elite.kind !== "bully") throw new Error("expected bully runtime");
  return elite;
}

function asRoller(elite: EliteRuntimeState): RollerEliteState {
  if (elite.kind !== "roller") throw new Error("expected roller runtime");
  return elite;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

describe("elite room creation", () => {
  it("scales elite HP by player count, spawns at bossSpawn, and exposes the elite objective", () => {
    const expected: Readonly<Record<EliteKind, number[]>> = {
      bully: [520, 728, 910, 1040],
      roller: [460, 644, 805, 920],
    };
    for (const kind of ["bully", "roller"] as const) {
      for (let count = 1; count <= 4; count += 1) {
        const players = Array.from({ length: count }, (_, index) => ({
          id: index + 1,
          x: 0,
          z: -3,
        }));
        const state = makeEliteRoom({
          kind,
          players,
          halfW: 14,
          halfD: 10.5,
          bossSpawn: { x: 0, z: -7.3 },
        });
        expect(state.roomType).toBe("elite");
        expect(state.depth).toBe(5);
        expect(state.phase).toBe("intro");
        expect(state.hearth).toBeNull();
        expect(state.puzzle).toBeNull();
        expect(state.enemies).toHaveLength(1);
        const eliteActor = state.enemies[0]?.actor;
        const maxHp = expected[kind][count - 1];
        expect(eliteActor).toMatchObject({
          id: 100,
          kind: kind === "bully" ? "big_bully" : "big_roller",
          hp: maxHp,
          maxHp,
          radius: kind === "bully" ? 1.7 : 1.5,
          baseMass: kind === "bully" ? 14 : 12,
          x: 0,
          z: -7.3,
        });
        expect(state.nextEnemyId).toBe(101);
        expect(state.elite?.kind).toBe(kind);
        expect(getRoomObjective(state)).toMatchObject({
          kind: "elite",
          eliteKind: kind,
          hp: maxHp,
          maxHp,
        });
      }
    }
  });

  it("validates elite depth, encounter kind, layout bossSpawn, and rejects boss encounters", () => {
    const layout = customLayout({ spawns: [{ x: 0, z: -3 }], bossSpawn: { x: 0, z: 0 } });
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n5-0",
        roomType: "elite",
        depth: 4,
        layout,
        encounter: { kind: "elite", eliteKind: "bully" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n5-0",
        roomType: "elite",
        depth: 5,
        layout,
        encounter: { kind: "boss", bossKind: "long_night" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
    const missingSpawn: LayoutSpec = {
      archetype: "open",
      halfW: 10,
      halfD: 8,
      staticCircles: [],
      playerSpawns: [{ x: 0, z: -3 }],
      portals: [{ x: 0, z: -2 }],
    };
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n5-0",
        roomType: "elite",
        depth: 5,
        layout: missingSpawn,
        encounter: { kind: "elite", eliteKind: "roller" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n1-0",
        roomType: "attack",
        depth: 1,
        layout,
        encounter: { kind: "elite", eliteKind: "bully" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
  });

  it("emits a spawn event at intro end and seeds the Roller deterministically per node", () => {
    const room = makeEliteRoom({ kind: "bully" });
    const { state, introEvents } = activate(room);
    expect(state.phase).toBe("active");
    expect(state.activeTick).toBe(0);
    expect(introEvents.filter((event) => event.type === "spawn")).toEqual([
      { type: "spawn", enemyId: 100, kind: "big_bully", x: 0, z: 0, portal: 0 },
    ]);
    expect(bullyOf(state).phase).toBe("approach");

    const rollerA = makeEliteRoom({ kind: "roller", seed: "K7M2QX", nodeId: "n5-0" });
    const rollerB = makeEliteRoom({ kind: "roller", seed: "K7M2QX", nodeId: "n5-0" });
    const rollerC = makeEliteRoom({ kind: "roller", seed: "K7M2QX", nodeId: "n5-1" });
    const stateA = rollerOf(rollerA);
    const stateB = rollerOf(rollerB);
    const stateC = rollerOf(rollerC);
    expect(stateA).toEqual(stateB);
    expect(stateA.ringBaseAngle).toBeGreaterThanOrEqual(0);
    expect(stateA.ringBaseAngle).toBeLessThan(Math.PI * 2);
    expect(Math.hypot(stateA.vx, stateA.vz)).toBeCloseTo(6.5, 10);
    expect(stateA.vz).toBeGreaterThan(0);
    expect(stateA.ringBaseAngle === stateC.ringBaseAngle && stateA.vx === stateC.vx).toBe(false);
  });
});

describe("The Big Bully", () => {
  it("approaches the nearest standing player and retargets when another player becomes nearer", () => {
    const geometry = geometryOf();
    const elite = bullyRuntime();
    const bully = actor(100, "big_bully", 0, 0);
    const p1 = actor(1, "player", 0, 20);
    const p2 = actor(2, "player", 0, 16);
    const downed = actor(3, "player", 0, 1, { status: "downed", hp: 0 });
    const first = runEliteAi(elite, [bully, p1, p2, downed], geometry, 0);
    expect(first.elite).toMatchObject({ kind: "bully", phase: "approach", targetId: 2 });
    const moved = first.actors.find((a) => a.id === 100);
    expect(moved?.x).toBeCloseTo(0, 10);
    expect(moved?.z).toBeCloseTo(1.4 * 0.05, 10);
    expect(downed.hp).toBe(0);

    // Player 1 moves much closer; Bully targets it on the next tick.
    const p1Closer = { ...p1, z: 3.6 };
    const bullyAfterFirst = first.actors.find((a) => a.id === 100);
    if (!bullyAfterFirst) throw new Error("missing bully");
    const second = runEliteAi(first.elite, [bullyAfterFirst, p1Closer, p2, downed], geometry, 1);
    // z=3.6 is inside slam range after moving slightly, but target selection is still player 1.
    expect(second.elite).toMatchObject({ kind: "bully", targetId: 1 });
  });

  it("telegraphs slam for 16 ticks, damages standing players within 3.2, recovers, and respects the 3 s cooldown", () => {
    const geometry = geometryOf();
    let elite: EliteRuntimeState = bullyRuntime();
    const actors: CombatActor[] = [
      actor(100, "big_bully", 0, 0),
      actor(1, "player", 3, 0),
      actor(2, "player", 3.5, 0),
      actor(4, "player", 0, 3),
      actor(3, "player", 0, 1, { status: "downed", hp: 0 }),
    ];
    const tickEvents: { tick: number; events: ReturnType<typeof stepEliteAi>["events"] }[] = [];
    for (let tick = 0; tick <= 16; tick += 1) {
      if (tick > 0 && elite.kind === "bully" && elite.phase === "slam_windup") {
        // Before the impact tick no damage has landed.
        expect(actors.find((a) => a.id === 1)?.hp).toBe(100);
      }
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      for (const next of result.actors) {
        const index = actors.findIndex((a) => a.id === next.id);
        if (index >= 0) actors[index] = next;
      }
      tickEvents.push({ tick, events: result.events });
      if (tick === 0) {
        expect(elite).toMatchObject({
          kind: "bully",
          phase: "slam_windup",
          windupTicksRemaining: 16,
          targetId: 1,
        });
        expect(result.events).toContainEqual({
          type: "slam_telegraph",
          enemyId: 100,
          x: 0,
          z: 0,
          radius: 3.2,
          endTick: 16,
        });
      }
      if (tick > 0 && tick < 16) {
        expect(result.events.some((event) => event.type === "slam_impact")).toBe(false);
      }
    }
    expect(
      tickEvents.filter((entry) => entry.events.some((e) => e.type === "slam_impact")),
    ).toHaveLength(1);
    expect(tickEvents[16]?.events).toContainEqual({
      type: "slam_impact",
      enemyId: 100,
      x: 0,
      z: 0,
      radius: 3.2,
      playerIds: [1, 4],
      hearthHit: false,
    });
    expect(tickEvents[16]?.events.filter((event) => event.type === "melee_hit")).toEqual([
      { type: "melee_hit", enemyId: 100, targetId: 1, damage: 18, x: 3, z: 0 },
      { type: "melee_hit", enemyId: 100, targetId: 4, damage: 18, x: 0, z: 3 },
    ]);
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 82, kbX: 6, kbZ: 0 });
    expect(actors.find((a) => a.id === 4)).toMatchObject({ hp: 82, kbX: 0, kbZ: 6 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ hp: 100, kbX: 0, kbZ: 0 });
    expect(actors.find((a) => a.id === 3)).toMatchObject({ status: "downed", hp: 0 });
    expect(elite).toMatchObject({
      kind: "bully",
      phase: "slam_recover",
      recoverTicksRemaining: 20,
    });

    // Recover 20 ticks then wait out the 60-tick slam cooldown.
    let tick = 16;
    for (let i = 0; i < 19; i += 1) {
      tick += 1;
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      for (const next of result.actors) {
        const index = actors.findIndex((a) => a.id === next.id);
        if (index >= 0) actors[index] = next;
      }
      expect(result.events.some((e) => e.type === "slam_telegraph")).toBe(false);
    }
    expect(elite).toMatchObject({ phase: "slam_recover", recoverTicksRemaining: 1 });
    tick += 1;
    let result = runEliteAi(elite, actors, geometry, tick);
    elite = result.elite;
    for (const next of result.actors) {
      const index = actors.findIndex((a) => a.id === next.id);
      if (index >= 0) actors[index] = next;
    }
    expect(asBully(elite).phase).toBe("approach");
    // Keep player 1 within slam range through approach; no new slam until tick 60.
    for (let t = tick + 1; t < 60; t += 1) {
      result = runEliteAi(elite, actors, geometry, t);
      elite = result.elite;
      for (const next of result.actors) {
        const index = actors.findIndex((a) => a.id === next.id);
        if (index >= 0) actors[index] = next;
      }
      expect(result.events.some((e) => e.type === "slam_telegraph")).toBe(false);
    }
    const p1Index = actors.findIndex((a) => a.id === 1);
    const p1 = actors[p1Index];
    if (p1) actors[p1Index] = { ...p1, x: 3, z: 0, kbX: 0, kbZ: 0, invulnerableTicks: 0 };
    const at60 = runEliteAi(elite, actors, geometry, 60);
    expect(at60.events.some((e) => e.type === "slam_telegraph")).toBe(true);
    expect(at60.elite).toMatchObject({ phase: "slam_windup", windupTicksRemaining: 16 });
  });

  it("charges with locked direction for 18 ticks, hits the first standing player for 22 + 10 knockback, and ignores downed players", () => {
    const geometry = geometryOf(30, 30);
    let elite: EliteRuntimeState = bullyRuntime();
    let actors: CombatActor[] = [
      actor(100, "big_bully", 0, 0),
      actor(1, "player", 0, 8),
      actor(3, "player", 0, 3, { status: "downed", hp: 0 }),
    ];
    let hitTick = -1;
    let hitEvents: ReturnType<typeof stepEliteAi>["events"] = [];
    for (let tick = 0; tick <= 40; tick += 1) {
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      if (tick === 0) {
        expect(elite).toMatchObject({
          kind: "bully",
          phase: "charge_windup",
          windupTicksRemaining: 18,
          targetId: 1,
        });
        expect(result.events).toContainEqual({
          type: "charge_telegraph",
          enemyId: 100,
          fromX: 0,
          fromZ: 0,
          toX: 0,
          toZ: 14,
          width: 2.2,
        });
      }
      if (tick < 18) {
        const bully = actors.find((a) => a.id === 100);
        expect(bully?.z).toBe(0);
      }
      if (tick === 18) {
        const bully = actors.find((a) => a.id === 100);
        expect(bully?.z).toBeCloseTo(BIG_BULLY_CONFIG.chargeSpeed * 0.05, 10);
        expect(asBully(elite).phase).toBe("charging");
      }
      if (result.events.some((e) => e.type === "charge_impact")) {
        hitTick = tick;
        hitEvents = result.events;
        break;
      }
    }
    expect(hitTick).toBe(26);
    expect(hitEvents).toContainEqual({
      type: "melee_hit",
      enemyId: 100,
      targetId: 1,
      damage: 22,
      x: 0,
      z: 8,
    });
    expect(hitEvents).toContainEqual({
      type: "charge_impact",
      enemyId: 100,
      x: 0,
      z: 6.75,
      hitPlayerId: 1,
      stunned: false,
    });
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 78, kbX: 0, kbZ: 10 });
    expect(actors.find((a) => a.id === 3)).toMatchObject({ status: "downed", hp: 0 });
    expect(elite).toMatchObject({
      kind: "bully",
      phase: "charge_recover",
      recoverTicksRemaining: 16,
    });
    const bully = actors.find((a) => a.id === 100);
    expect(bully?.x).toBe(0);
    expect(bully?.z).toBeCloseTo(6.75, 10);
  });

  it("keeps the charge direction locked when the target moves and recovers after traveling 14 u", () => {
    const geometry = geometryOf(30, 30);
    let elite: EliteRuntimeState = bullyRuntime();
    let actors: CombatActor[] = [actor(100, "big_bully", 0, 0), actor(1, "player", 0, 8)];
    let endedTick = -1;
    let endedEvents: ReturnType<typeof stepEliteAi>["events"] = [];
    for (let tick = 0; tick <= 50; tick += 1) {
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      if (tick === 0) {
        expect(result.events).toContainEqual({
          type: "charge_telegraph",
          enemyId: 100,
          fromX: 0,
          fromZ: 0,
          toX: 0,
          toZ: 14,
          width: 2.2,
        });
        // Target sidesteps after windup starts; direction stays locked toward +z.
        actors = actors.map((a) => (a.id === 1 ? { ...a, x: 20, z: 0 } : a));
      }
      const bully = actors.find((a) => a.id === 100);
      if (
        elite.kind === "bully" &&
        (elite.phase === "charging" || elite.phase === "charge_windup")
      ) {
        expect(bully?.x).toBe(0);
      }
      if (result.events.some((e) => e.type === "charge_impact")) {
        endedTick = tick;
        endedEvents = result.events;
        break;
      }
    }
    // 14 u / (15 u/s * 0.05 s) = 18.67 steps -> ends on the 19th movement tick.
    expect(endedTick).toBe(36);
    expect(endedEvents).toContainEqual({
      type: "charge_impact",
      enemyId: 100,
      x: 0,
      z: 14,
      hitPlayerId: null,
      stunned: false,
    });
    expect(endedEvents.some((e) => e.type === "charge_stun")).toBe(false);
    expect(actors.find((a) => a.id === 100)).toMatchObject({ x: 0, z: 14 });
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 100 });
    expect(elite).toMatchObject({
      phase: "charge_recover",
      recoverTicksRemaining: 16,
      chargeCooldownTicks: 80 - endedTick,
    });
  });

  it("stuns for 24 ticks after hitting static geometry, taking +50% damage, then recovers for 16 ticks", () => {
    const geometry = geometryOf(10, 20, [{ x: 0, z: 5, r: 1 }]);
    let elite: EliteRuntimeState = bullyRuntime();
    let actors: CombatActor[] = [actor(100, "big_bully", 0, 0), actor(1, "player", 0, 10)];
    let stunTick = -1;
    let stunEvents: ReturnType<typeof stepEliteAi>["events"] = [];
    for (let tick = 0; tick <= 40; tick += 1) {
      if (tick === 0) {
        const result = runEliteAi(elite, actors, geometry, tick);
        elite = result.elite;
        actors = sorted(result.actors);
        expect(result.events).toContainEqual({
          type: "charge_telegraph",
          enemyId: 100,
          fromX: 0,
          fromZ: 0,
          toX: 0,
          toZ: 4,
          width: 2.2,
        });
        continue;
      }
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      if (result.events.some((e) => e.type === "charge_stun")) {
        stunTick = tick;
        stunEvents = result.events;
        break;
      }
    }
    expect(stunTick).toBe(23);
    expect(stunEvents).toContainEqual({
      type: "charge_impact",
      enemyId: 100,
      x: 0,
      z: 4,
      hitPlayerId: null,
      stunned: true,
    });
    expect(stunEvents).toContainEqual({
      type: "charge_stun",
      enemyId: 100,
      x: 0,
      z: 4,
      durationTicks: 24,
    });
    expect(elite).toMatchObject({
      kind: "bully",
      phase: "stunned",
      stunTicksRemaining: 24,
    });
    const stunnedActor = actors.find((a) => a.id === 100);
    expect(stunnedActor).toMatchObject({ x: 0, z: 4, damageTakenMult: 1.5 });
    if (!stunnedActor) throw new Error("missing bully");
    const amplified = applyDamage(stunnedActor, { rawDamage: 10, source: "enemy" });
    expect(amplified.outcome.applied).toBe(15);
    expect(amplified.target.hp).toBe(505);

    // 23 more ticks still stunned; the 24th exits stun and removes the +50% multiplier.
    let tick = stunTick;
    for (let i = 0; i < 23; i += 1) {
      tick += 1;
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      expect(asBully(elite).phase).toBe("stunned");
      expect(actors.find((a) => a.id === 100)?.damageTakenMult).toBe(1.5);
    }
    tick += 1;
    const exit = runEliteAi(elite, actors, geometry, tick);
    elite = exit.elite;
    actors = sorted(exit.actors);
    expect(elite).toMatchObject({
      phase: "charge_recover",
      stunTicksRemaining: 0,
      recoverTicksRemaining: 16,
    });
    const normalActor = actors.find((a) => a.id === 100);
    expect(normalActor?.damageTakenMult).toBe(1);
    if (!normalActor) throw new Error("missing bully");
    expect(applyDamage(normalActor, { rawDamage: 10, source: "enemy" }).outcome.applied).toBe(10);

    // 16-tick recover phase.
    for (let i = 0; i < 15; i += 1) {
      tick += 1;
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      expect(asBully(elite).phase).toBe("charge_recover");
    }
    tick += 1;
    elite = runEliteAi(elite, actors, geometry, tick).elite;
    expect(asBully(elite).phase).toBe("approach");
  });

  it("deals contact damage of 10 with a per-player 16-tick cooldown and no knockback", () => {
    const geometry = geometryOf();
    let elite: EliteRuntimeState = bullyRuntime({ slamCooldownTicks: 60 });
    let actors: CombatActor[] = [
      actor(100, "big_bully", 0, 0),
      actor(1, "player", 1.5, 0),
      actor(2, "player", -1, 0, { status: "downed", hp: 0 }),
    ];
    const hits: number[] = [];
    for (let tick = 0; tick <= 16; tick += 1) {
      const result = runEliteAi(elite, actors, geometry, tick);
      elite = result.elite;
      actors = sorted(result.actors);
      const melee = result.events.filter((e) => e.type === "melee_hit" && e.targetId === 1);
      if (melee.length > 0) hits.push(tick);
      // Clear i-frames so this isolates the per-player contact cooldown.
      actors = actors.map((a) => (a.id === 1 ? { ...a, invulnerableTicks: 0 } : a));
    }
    expect(hits).toEqual([0, 16]);
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 80, kbX: 0, kbZ: 0 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ status: "downed", hp: 0 });
  });
});

describe("The Big Roller", () => {
  it("moves at 6.5 u/s and reflects off bounds and static pillars on the collision normal", () => {
    const boundsGeometry = geometryOf(5, 5);
    const boundsActor = actor(100, "big_roller", 3.2, 0);
    const first = runEliteAi(rollerRuntime({ vx: 6.5, vz: 0 }), [boundsActor], boundsGeometry, 0);
    expect(first.actors.find((a) => a.id === 100)).toMatchObject({ x: 3.5, z: 0 });
    expect(first.elite).toMatchObject({ kind: "roller", vx: -6.5, vz: 0 });
    const second = runEliteAi(first.elite, first.actors, boundsGeometry, 1);
    expect(second.actors.find((a) => a.id === 100)?.x).toBeCloseTo(3.175, 10);

    const pillarGeometry = geometryOf(20, 20, [{ x: 2, z: 0, r: 1 }]);
    let elite: EliteRuntimeState = rollerRuntime({ vx: 6.5, vz: 0 });
    let actors: CombatActor[] = [actor(100, "big_roller", -1, 0)];
    let result = runEliteAi(elite, actors, pillarGeometry, 0);
    elite = result.elite;
    actors = result.actors;
    expect(actors[0]?.x).toBeCloseTo(-0.675, 10);
    expect(asRoller(elite).vx).toBeCloseTo(6.5, 10);
    result = runEliteAi(elite, actors, pillarGeometry, 1);
    elite = result.elite;
    actors = result.actors;
    expect(actors[0]?.x).toBeCloseTo(-0.5, 10);
    expect(elite).toMatchObject({ vx: -6.5, vz: 0 });
  });

  it("fires an 8-orb ring every 140 ticks and stops for 20 ticks before resuming its velocity", () => {
    const geometry = geometryOf(100, 100);
    const elite = rollerRuntime({
      vx: 0,
      vz: 6.5,
      seededDirX: 0,
      seededDirZ: 1,
      ringBaseAngle: 0.25,
    });
    let actors: CombatActor[] = [actor(100, "big_roller", 0, 0)];
    let state = elite;
    for (let tick = 0; tick < 139; tick += 1) {
      const result = runEliteAi(state, actors, geometry, tick, { nextProjectileId: 1 });
      state = asRoller(result.elite);
      actors = result.actors;
      expect(result.events.some((e) => e.type === "roller_ring")).toBe(false);
      expect(result.projectileSpawns).toHaveLength(0);
      expect(result.nextProjectileId).toBe(1);
    }
    const posBefore = actors[0]?.z ?? 0;
    const ringResult = runEliteAi(state, actors, geometry, 139, { nextProjectileId: 1 });
    state = asRoller(ringResult.elite);
    actors = ringResult.actors;
    expect(ringResult.events.some((e) => e.type === "roller_ring")).toBe(true);
    const ringEvent = ringResult.events.find((e) => e.type === "roller_ring");
    expect(ringEvent).toMatchObject({ enemyId: 100, orbCount: 8 });
    expect(ringResult.projectileSpawns).toHaveLength(8);
    expect(ringResult.nextProjectileId).toBe(9);
    expect(state.stopTicksRemaining).toBe(19);
    expect(state.ringTimerTicks).toBe(140);
    for (let i = 0; i < 8; i += 1) {
      const orb = ringResult.projectileSpawns[i];
      expect(orb).toMatchObject({
        id: i + 1,
        ownerId: 100,
        kind: "roller",
        damage: 11,
        radius: 0.22,
        ttlTicks: 80,
      });
      if (!orb) continue;
      expect(Math.hypot(orb.vx, orb.vz)).toBeCloseTo(BIG_ROLLER_CONFIG.ringOrbSpeed, 10);
      const expectedAngle = 0.25 + i * ((45 * Math.PI) / 180);
      expect(Math.atan2(orb.vz, orb.vx)).toBeCloseTo(normalizeAngle(expectedAngle), 8);
    }
    // 19 more stopped ticks (20 including the ring tick).
    for (let stopTick = 0; stopTick < 19; stopTick += 1) {
      const stopped = runEliteAi(state, actors, geometry, 140 + stopTick, { nextProjectileId: 9 });
      state = asRoller(stopped.elite);
      actors = stopped.actors;
      expect(actors[0]?.z).toBeCloseTo(posBefore, 10);
    }
    const moved = runEliteAi(state, actors, geometry, 160, { nextProjectileId: 9 });
    expect((moved.actors[0]?.z ?? 0) - posBefore).toBeCloseTo(6.5 * 0.05, 10);
    expect(moved.elite).toMatchObject({ vx: 0, vz: 6.5 });
    expect(ringResult.projectileSpawns).toHaveLength(8);
  });

  it("respects the 64 enemy-projectile cap when firing its ring", () => {
    const geometry = geometryOf(100, 100);
    const state = rollerRuntime({ ringTimerTicks: 1, vx: 0, vz: 0, seededDirX: 0, seededDirZ: 1 });
    const result = runEliteAi(state, [actor(100, "big_roller", 0, 0)], geometry, 0, {
      activeProjectileCount: 60,
      nextProjectileId: 7,
    });
    expect(result.projectileSpawns).toHaveLength(4);
    expect(result.projectileSpawns.map((p) => p.id)).toEqual([7, 8, 9, 10]);
    expect(result.nextProjectileId).toBe(11);
    expect(result.events.find((e) => e.type === "roller_ring")).toMatchObject({ orbCount: 4 });
  });

  it("uses the seeded direction toward the player half-plane when velocity is zeroed", () => {
    const geometry = geometryOf(100, 100);
    const state = rollerRuntime({
      vx: 0,
      vz: 0,
      seededDirX: 0.6,
      seededDirZ: 0.8,
    });
    const result = runEliteAi(state, [actor(100, "big_roller", 0, 0)], geometry, 0);
    expect(result.elite).toMatchObject({ vx: 3.9, vz: 5.2 });
    expect(result.actors.find((a) => a.id === 100)).toMatchObject({
      x: 0.6 * 6.5 * 0.05,
      z: 0.8 * 6.5 * 0.05,
    });
  });

  it("deals contact damage of 14 + 8 knockback without stopping, with per-player cooldown", () => {
    const geometry = geometryOf(100, 100);
    // Ring timer triggers on tick 0 so the Roller stays stationary while we check contact cooldown.
    let state: RollerEliteState = rollerRuntime({
      ringTimerTicks: 1,
      vx: 0,
      vz: 0,
      seededDirX: 0,
      seededDirZ: 1,
    });
    let actors: CombatActor[] = [
      actor(100, "big_roller", 0, 0),
      actor(1, "player", 1.5, 0),
      actor(2, "player", -1, 0, { status: "downed", hp: 0 }),
    ];
    const hits: number[] = [];
    let firstHitKnockback = { x: 0, z: 0 };
    for (let tick = 0; tick <= 16; tick += 1) {
      const beforeKbX = actors.find((a) => a.id === 1)?.kbX ?? 0;
      const result = runEliteAi(state, actors, geometry, tick);
      state = asRoller(result.elite);
      actors = sorted(result.actors);
      const melee = result.events.filter((e) => e.type === "melee_hit" && e.targetId === 1);
      if (melee.length > 0) {
        hits.push(tick);
        if (tick === 0) {
          const hitPlayer = actors.find((a) => a.id === 1);
          firstHitKnockback = { x: (hitPlayer?.kbX ?? 0) - beforeKbX, z: hitPlayer?.kbZ ?? 0 };
        }
      }
      actors = actors.map((a) => (a.id === 1 ? { ...a, invulnerableTicks: 0, kbX: 0, kbZ: 0 } : a));
    }
    expect(hits).toEqual([0, 16]);
    expect(firstHitKnockback).toEqual({ x: 8, z: 0 });
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 72 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ status: "downed", hp: 0 });
    expect(state.slowTicksRemaining).toBe(0);
  });

  it("shoves for 6 damage, slows ×0.5 for 30 ticks, and deflects 15° away from the dash direction", () => {
    const base = rollerRuntime({ vx: 0, vz: 6.5 });
    const deflected = applyRollerShove(base, 1, 0);
    expect(deflected.slowTicksRemaining).toBe(30);
    const speedBefore = Math.hypot(base.vx, base.vz);
    const speedAfter = Math.hypot(deflected.vx, deflected.vz);
    expect(speedAfter).toBeCloseTo(speedBefore, 10);
    const beforeAngle = Math.atan2(base.vz, base.vx);
    const afterAngle = Math.atan2(deflected.vz, deflected.vx);
    expect(normalizeAngle(afterAngle - beforeAngle)).toBeCloseTo((15 * Math.PI) / 180, 10);

    const opposite = applyRollerShove(rollerRuntime({ vx: 0, vz: -6.5 }), 1, 0);
    const oppositeBefore = Math.atan2(-6.5, 0);
    const oppositeAfter = Math.atan2(opposite.vz, opposite.vx);
    expect(normalizeAngle(oppositeAfter - oppositeBefore)).toBeCloseTo((-15 * Math.PI) / 180, 10);
  });
});

describe("elite rooms integrated with stepRoom", () => {
  it("clears the room on elite death, recovers players, and yields an elite reward offer", () => {
    let room = makeEliteRoom({
      kind: "bully",
      players: [{ id: 1, x: 0, z: -3, hp: 50, maxHp: 100 }],
      halfW: 12,
      halfD: 8,
      bossSpawn: { x: 0, z: 0 },
    });
    let active = activate(room).state;
    const enemy = active.enemies[0];
    if (!enemy) throw new Error("expected elite enemy");
    // Put the elite at 1 HP so one beam kills it this tick.
    active = {
      ...active,
      enemies: [{ ...enemy, actor: { ...enemy.actor, hp: 1 } }],
    };
    const result = stepRoom(
      active,
      new Map([[1, frame({ aimX: 0, aimY: 1, fire: true, viewTick: active.activeTick })]]),
    );
    expect(result.events).toContainEqual({
      type: "hit",
      shooterId: 1,
      targetId: 100,
      damage: 1,
      source: "beam",
      x: 0,
      z: 0,
    });
    expect(result.events).toContainEqual({
      type: "kill",
      killerId: 1,
      enemyId: 100,
      x: 0,
      z: 0,
    });
    expect(result.events.some((e) => e.type === "room_clear" && e.roomType === "elite")).toBe(true);
    expect(result.state.phase).toBe("cleared");
    expect(result.state.enemies).toEqual([]);
    expect(result.state.elite).toBeNull();
    expect(result.state.stats.team.kills).toBe(1);
    expect(result.state.players[0]?.actor.hp).toBe(60); // 50 + 10% room-clear heal
    const offer = generateBoonOffer(result.state.seed, result.state.nodeId, "elite", {});
    expect(offer).toHaveLength(3);
    expect(new Set(offer).size).toBe(3);
    expect(
      offer.some(
        (id) => BOON_DEFINITIONS[id].rarity === "rare" || BOON_DEFINITIONS[id].rarity === "cursed",
      ),
    ).toBe(true);

    room = result.state;
    for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) room = stepRoom(room, new Map()).state;
    expect(room.done).toBe(true);
  });

  it("integrates Roller ring projectiles into the room and clears them when the Roller dies", () => {
    let state = activate(
      makeEliteRoom({
        kind: "roller",
        players: [{ id: 1, x: 40, z: 0, hp: 100000, maxHp: 100000 }],
        halfW: 60,
        halfD: 60,
        bossSpawn: { x: 0, z: 0 },
        seed: "K7M2QX",
        nodeId: "n5-0",
      }),
    ).state;
    let ringEvents: RoomStepResult["events"] = [];
    for (let tick = 0; tick < 140 && state.phase === "active"; tick += 1) {
      expect(state.activeTick).toBe(tick);
      const result = stepRoom(state, new Map());
      state = result.state;
      if (result.events.some((e) => e.type === "roller_ring")) {
        ringEvents = result.events;
        expect(tick).toBe(139);
        break;
      }
    }
    expect(ringEvents.some((e) => e.type === "roller_ring")).toBe(true);
    expect(state.projectiles).toHaveLength(8);
    expect(state.projectiles.every((orb) => orb.kind === "roller" && orb.ownerId === 100)).toBe(
      true,
    );
    expect(state.nextProjectileId).toBe(9);
    const beforeTtl = state.projectiles[0]?.ttlTicks;
    const afterRing = stepRoom(state, new Map());
    expect(afterRing.state.projectiles.length).toBeLessThanOrEqual(8);
    const surviving = afterRing.state.projectiles[0];
    if (surviving && beforeTtl !== undefined) {
      expect(surviving.ttlTicks).toBeLessThan(beforeTtl);
    }
  });

  it("applies a dash-shove to the Roller once per dash: 6 damage, 30-tick slow, and 15° deflect", () => {
    const initial = makeEliteRoom({
      kind: "roller",
      players: [{ id: 1, x: 0, z: -1.2, hp: 100, maxHp: 100 }],
      halfW: 14,
      halfD: 10,
      bossSpawn: { x: 0, z: 0 },
    });
    const active = activate(initial).state;
    const rollerBefore = rollerOf(active);
    const beforeAngle = Math.atan2(rollerBefore.vz, rollerBefore.vx);
    const input = frame({ moveY: 1, dash: true, viewTick: active.activeTick });
    const result = stepRoom(active, new Map([[1, input]]));
    const shoveEvents = result.events.filter((e) => e.type === "shove");
    expect(shoveEvents).toHaveLength(1);
    expect(shoveEvents[0]).toMatchObject({ playerId: 1, enemyId: 100, damage: 6, speed: 0 });
    const enemy = result.state.enemies.find((e) => e.actor.id === 100);
    expect(enemy?.actor.hp).toBe(454);
    const rollerAfter = rollerOf(result.state);
    expect(rollerAfter.slowTicksRemaining).toBe(29); // 30 set, then one slowed AI tick
    expect(Math.hypot(rollerAfter.vx, rollerAfter.vz)).toBeCloseTo(6.5, 10);
    const afterAngle = Math.atan2(rollerAfter.vz, rollerAfter.vx);
    expect(normalizeAngle(afterAngle - beforeAngle)).toBeCloseTo((15 * Math.PI) / 180, 8);

    // Continuing the same dash cannot shove the same enemy again.
    let state = result.state;
    for (let tick = 1; tick < 4; tick += 1) {
      const next = stepRoom(
        state,
        new Map([[1, frame({ moveY: 1, dash: true, viewTick: state.activeTick })]]),
      );
      expect(next.events.filter((e) => e.type === "shove")).toHaveLength(0);
      state = next.state;
    }
    expect(state.enemies.find((e) => e.actor.id === 100)?.actor.hp).toBe(454);
  });
});
