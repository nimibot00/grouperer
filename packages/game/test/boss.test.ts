import type { InputFrame } from "@grouperer/protocol";
import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type {
  ActorKind,
  BossAbilityKind,
  BossRuntimeState,
  CombatActor,
  LayoutSpec,
  RoomState,
  RoomStepResult,
  StaticCircle,
} from "../src/index.js";
import {
  createBossRuntime,
  createCombatActor,
  createRoomState,
  generateBoonOffer,
  getRoomObjective,
  neutralInput,
  ROOM_CLEARED_TICKS,
  stepBossAi,
  stepRoom,
} from "../src/index.js";

function frame(patch: Partial<InputFrame> = {}): InputFrame {
  return { ...neutralInput(patch.viewTick ?? 0), ...patch };
}

function geometryOf(
  halfW = 60,
  halfD = 60,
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

function runBossAi(
  boss: BossRuntimeState,
  actors: readonly CombatActor[],
  geometry: StaticGeometry,
  tick: number,
  options: {
    runSeed?: string;
    nodeId?: string;
    activeProjectileCount?: number;
    nextProjectileId?: number;
  } = {},
): ReturnType<typeof stepBossAi> {
  return stepBossAi({
    actors: sorted(actors),
    boss,
    geometry,
    tick,
    runSeed: options.runSeed ?? "K7M2QX",
    nodeId: options.nodeId ?? "n6-0",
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
  while (spawns.length < 4) spawns.push({ x: options.halfW ?? 15, z: options.halfD ?? 11 });
  return {
    archetype: "open",
    halfW: options.halfW ?? 15,
    halfD: options.halfD ?? 11,
    staticCircles: options.staticCircles ?? [],
    playerSpawns: spawns,
    portals: options.portals ?? [
      { x: 5, z: 0 },
      { x: -5, z: 0 },
      { x: 0, z: 5 },
      { x: 0, z: -5 },
    ],
    bossSpawn: options.bossSpawn ?? { x: 0, z: 0 },
  };
}

function makeBossRoom(options: {
  players?: { id: number; x: number; z: number; hp?: number; maxHp?: number }[];
  halfW?: number;
  halfD?: number;
  bossSpawn?: { x: number; z: number };
  seed?: string;
  nodeId?: string;
  portals?: { x: number; z: number }[];
  staticCircles?: StaticCircle[];
}): RoomState {
  const players = options.players ?? [{ id: 1, x: 0, z: -8 }];
  return createRoomState({
    runSeed: options.seed ?? "K7M2QX",
    nodeId: options.nodeId ?? "n6-0",
    roomType: "boss",
    depth: 6,
    layout: customLayout({
      spawns: players.map(({ x, z }) => ({ x, z })),
      ...(options.halfW !== undefined ? { halfW: options.halfW } : {}),
      ...(options.halfD !== undefined ? { halfD: options.halfD } : {}),
      ...(options.bossSpawn !== undefined ? { bossSpawn: options.bossSpawn } : {}),
      ...(options.portals !== undefined ? { portals: options.portals } : {}),
      ...(options.staticCircles !== undefined ? { staticCircles: options.staticCircles } : {}),
    }),
    encounter: { kind: "boss", bossKind: "long_night" },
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

function bossOf(state: RoomState): BossRuntimeState {
  if (state.boss?.kind !== "long_night") throw new Error("expected boss state");
  return state.boss;
}

function castAbilities(
  seed: string,
  nodeId: string,
  hp: number,
  maxHp: number,
  count: number,
): BossAbilityKind[] {
  const geometry = geometryOf();
  let boss = createBossRuntime(100);
  let actors: CombatActor[] = [
    actor(100, "long_night", 0, 0, { hp, maxHp }),
    actor(1, "player", 10, 0, { hp: 1_000_000, maxHp: 1_000_000 }),
  ];
  const abilities: BossAbilityKind[] = [];
  for (let tick = 0; tick < 30_000 && abilities.length < count; tick += 1) {
    const before = boss.fsmPhase;
    const result = runBossAi(boss, actors, geometry, tick, {
      runSeed: seed,
      nodeId,
      nextProjectileId: 1,
    });
    boss = result.boss;
    actors = sorted(result.actors);
    if (before === "approach" && boss.fsmPhase !== "approach" && boss.ability !== null) {
      abilities.push(boss.ability);
    }
  }
  return abilities;
}

describe("boss room creation", () => {
  it("scales The Long Night HP by player count, spawns at bossSpawn, and exposes the boss objective", () => {
    const expectedHp = [1600, 2240, 2800, 3200];
    for (let count = 1; count <= 4; count += 1) {
      const players = Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        x: 0,
        z: -8,
      }));
      const state = makeBossRoom({
        players,
        halfW: 15,
        halfD: 11,
        bossSpawn: { x: 0, z: -7.8 },
      });
      expect(state.roomType).toBe("boss");
      expect(state.depth).toBe(6);
      expect(state.hearth).toBeNull();
      expect(state.puzzle).toBeNull();
      expect(state.elite).toBeNull();
      expect(state.enemies).toHaveLength(1);
      const bossActor = state.enemies[0]?.actor;
      const maxHp = expectedHp[count - 1];
      expect(bossActor).toMatchObject({
        id: 100,
        kind: "long_night",
        hp: maxHp,
        maxHp,
        radius: 2.2,
        baseMass: 24,
        x: 0,
        z: -7.8,
      });
      expect(state.boss).toMatchObject({
        kind: "long_night",
        id: 100,
        fsmPhase: "approach",
        hpPhase: 1,
        ability: null,
        cooldownTicks: 0,
        addWavesTriggered: [false, false, false],
      });
      expect(state.nextEnemyId).toBe(101);
      expect(getRoomObjective(state)).toMatchObject({
        kind: "boss",
        bossKind: "long_night",
        hp: maxHp,
        maxHp,
        phase: 1,
        fsmPhase: "approach",
      });
    }
  });

  it("validates boss depth, encounter, and layout spawn", () => {
    const layout = customLayout({ spawns: [{ x: 0, z: -8 }], bossSpawn: { x: 0, z: 0 } });
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n6-0",
        roomType: "boss",
        depth: 5,
        layout,
        encounter: { kind: "boss", bossKind: "long_night" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n6-0",
        roomType: "boss",
        depth: 6,
        layout,
        encounter: { kind: "elite", eliteKind: "bully" },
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
        encounter: { kind: "boss", bossKind: "long_night" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
    const noSpawn: LayoutSpec = {
      archetype: "open",
      halfW: 15,
      halfD: 11,
      staticCircles: [],
      playerSpawns: [{ x: 0, z: -8 }],
      portals: [{ x: 5, z: 0 }],
    };
    expect(() =>
      createRoomState({
        runSeed: "K7M2QX",
        nodeId: "n6-0",
        roomType: "boss",
        depth: 6,
        layout: noSpawn,
        encounter: { kind: "boss", bossKind: "long_night" },
        players: [{ id: 1 }],
      }),
    ).toThrow(RangeError);
  });

  it("emits a spawn event at intro end and starts acting on the first active tick", () => {
    const room = makeBossRoom({
      players: [{ id: 1, x: 0, z: -10, hp: 1000, maxHp: 1000 }],
      bossSpawn: { x: 0, z: 0 },
    });
    const { state, introEvents } = activate(room);
    expect(introEvents.filter((event) => event.type === "spawn")).toEqual([
      { type: "spawn", enemyId: 100, kind: "long_night", x: 0, z: 0, portal: 0 },
    ]);
    expect(state.phase).toBe("active");
    expect(state.activeTick).toBe(0);
    expect(bossOf(state).fsmPhase).toBe("approach");
    const result = stepRoom(state, new Map());
    const boss = bossOf(result.state);
    expect(boss.fsmPhase).not.toBe("approach");
    expect(boss.ability).not.toBeNull();
    const objective = getRoomObjective(result.state);
    expect(objective).toMatchObject({ kind: "boss", phase: 1, fsmPhase: boss.fsmPhase });
    if (boss.ability === "stomp") {
      expect(result.events.some((e) => e.type === "boss_stomp_telegraph")).toBe(true);
    } else if (boss.ability === "shockwave") {
      expect(result.events.some((e) => e.type === "boss_shockwave_telegraph")).toBe(true);
    }
  });
});

describe("The Long Night movement and contact", () => {
  it("moves toward the nearest standing player between casts at 1.4 u/s", () => {
    const geometry = geometryOf();
    const bossState: BossRuntimeState = { ...createBossRuntime(100), cooldownTicks: 50 };
    const bossActor = actor(100, "long_night", 0, 0);
    const p1 = actor(1, "player", 0, 20);
    const p2 = actor(2, "player", 0, 12);
    const downed = actor(3, "player", 0, 1, { status: "downed", hp: 0 });
    const first = runBossAi(bossState, [bossActor, p1, p2, downed], geometry, 0);
    expect(first.boss).toMatchObject({ fsmPhase: "approach", targetId: 2, cooldownTicks: 49 });
    expect(first.actors.find((a) => a.id === 100)).toMatchObject({
      x: 0,
      z: 1.4 * 0.05,
    });
    expect(first.events.some((e) => e.type === "boss_phase")).toBe(false);

    // Player 1 becomes nearer; the boss retargets it on the next tick.
    const p1Closer = { ...p1, z: 12.5 };
    const bossAfterFirst = first.actors.find((a) => a.id === 100);
    if (!bossAfterFirst) throw new Error("missing boss");
    const p2Further = { ...p2, z: 20 };
    const second = runBossAi(
      first.boss,
      [bossAfterFirst, p1Closer, p2Further, downed],
      geometry,
      1,
    );
    expect(second.boss.targetId).toBe(1);
  });

  it("deals contact damage of 12 + 8 knockback with an 18-tick per-player cooldown", () => {
    const geometry = geometryOf();
    // Stand in a long stomp windup centered far away so contact is isolated.
    let boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "stomp_windup",
      ability: "stomp",
      windupTicksRemaining: 100,
      anchorX: 100,
      anchorZ: 100,
    };
    let actors: CombatActor[] = [
      actor(100, "long_night", 0, 0),
      actor(1, "player", 2.5, 0),
      actor(2, "player", -2.5, 0, { status: "downed", hp: 0 }),
    ];
    const hits: number[] = [];
    let firstKb = { x: 0, z: 0 };
    for (let tick = 0; tick <= 18; tick += 1) {
      const beforeKbX = actors.find((a) => a.id === 1)?.kbX ?? 0;
      const result = runBossAi(boss, actors, geometry, tick);
      boss = result.boss;
      actors = sorted(result.actors);
      const melee = result.events.filter((e) => e.type === "melee_hit" && e.targetId === 1);
      if (melee.length > 0) {
        hits.push(tick);
        if (tick === 0) {
          const hitPlayer = actors.find((a) => a.id === 1);
          firstKb = { x: (hitPlayer?.kbX ?? 0) - beforeKbX, z: hitPlayer?.kbZ ?? 0 };
        }
      }
      actors = actors.map((a) => (a.id === 1 ? { ...a, invulnerableTicks: 0, kbX: 0, kbZ: 0 } : a));
    }
    expect(hits).toEqual([0, 18]);
    expect(firstKb).toEqual({ x: 8, z: 0 });
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 76 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ status: "downed", hp: 0 });
  });
});

describe("The Long Night phases, add waves, and ability rotation", () => {
  it("emits phase transitions and each add wave once at 66/33/15%", () => {
    const geometry = geometryOf();
    let boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "stomp_windup",
      ability: "stomp",
      windupTicksRemaining: 10_000,
      anchorX: 100,
      anchorZ: 100,
    };
    let actors: CombatActor[] = [
      actor(100, "long_night", 0, 0, { hp: 1600, maxHp: 1600 }),
      actor(1, "player", 20, 0),
    ];
    const setBossHp = (hp: number): void => {
      actors = actors.map((a) => (a.id === 100 ? { ...a, hp } : a));
    };
    const step = (tick: number) => {
      const result = runBossAi(boss, actors, geometry, tick);
      boss = result.boss;
      actors = sorted(result.actors);
      return result;
    };

    let result = step(0);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
    expect(result.summons).toEqual([]);

    setBossHp(1057); // 66.06% still P1
    result = step(1);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
    expect(result.summons).toEqual([]);
    expect(boss.hpPhase).toBe(1);

    setBossHp(1056); // exactly 66% -> P2 + wave 0
    result = step(2);
    expect(result.events.filter((e) => e.type === "boss_phase")).toEqual([
      { type: "boss_phase", enemyId: 100, phase: 2, x: 0, z: 0 },
    ]);
    expect(result.summons).toEqual([
      {
        waveIndex: 0,
        enemies: { gloomling: 2, skitter: 2, spitter: 0, bulwark: 0 },
        count: 4,
      },
    ]);
    expect(boss.hpPhase).toBe(2);
    expect(boss.addWavesTriggered).toEqual([true, false, false]);

    // Same HP again: no duplicate phase or summon.
    result = step(3);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
    expect(result.summons).toEqual([]);

    setBossHp(528); // exactly 33% -> stays P2, wave 1
    result = step(4);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
    expect(result.summons).toEqual([
      {
        waveIndex: 1,
        enemies: { gloomling: 2, skitter: 2, spitter: 0, bulwark: 0 },
        count: 4,
      },
    ]);
    expect(boss.hpPhase).toBe(2);
    expect(boss.addWavesTriggered).toEqual([true, true, false]);

    setBossHp(527); // 32.94% -> P3, no new wave yet
    result = step(5);
    expect(result.events.filter((e) => e.type === "boss_phase")).toEqual([
      { type: "boss_phase", enemyId: 100, phase: 3, x: 0, z: 0 },
    ]);
    expect(result.summons).toEqual([]);
    expect(boss.hpPhase).toBe(3);

    setBossHp(240); // exactly 15% -> wave 2
    result = step(6);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
    expect(result.summons).toEqual([
      {
        waveIndex: 2,
        enemies: { gloomling: 2, skitter: 1, spitter: 0, bulwark: 0 },
        count: 3,
      },
    ]);
    expect(boss.addWavesTriggered).toEqual([true, true, true]);

    // Further damage does not re-trigger any wave.
    setBossHp(100);
    result = step(7);
    expect(result.summons).toEqual([]);
    expect(result.events.some((e) => e.type === "boss_phase")).toBe(false);
  });

  it("triggers every crossed wave in order when HP jumps across several thresholds", () => {
    const geometry = geometryOf();
    const boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "stomp_windup",
      ability: "stomp",
      windupTicksRemaining: 100,
      anchorX: 100,
      anchorZ: 100,
    };
    const actors: CombatActor[] = [
      actor(100, "long_night", 0, 0, { hp: 200, maxHp: 1600 }), // 12.5% -> waves 0,1,2
      actor(1, "player", 20, 0),
    ];
    const result = runBossAi(boss, actors, geometry, 0);
    expect(result.events.filter((e) => e.type === "boss_phase")).toEqual([
      { type: "boss_phase", enemyId: 100, phase: 3, x: 0, z: 0 },
    ]);
    expect(result.summons.map((s) => s.waveIndex)).toEqual([0, 1, 2]);
    expect(result.boss.addWavesTriggered).toEqual([true, true, true]);
  });

  it("picks deterministically on the boss stream, keeps picks legal by phase, and never picks the same ability 3 times in a row", () => {
    expect(castAbilities("K7M2QX", "n6-0", 1600, 1600, 6)).toEqual([
      "stomp",
      "stomp",
      "volley",
      "volley",
      "stomp",
      "volley",
    ]);
    expect(castAbilities("K7M2QX", "n6-1", 1600, 1600, 6)).toEqual([
      "volley",
      "stomp",
      "stomp",
      "volley",
      "volley",
      "stomp",
    ]);
    const p2 = castAbilities("K7M2QX", "n6-0", 800, 1600, 6);
    expect(p2).toEqual(["stomp", "stomp", "volley", "shockwave", "stomp", "shockwave"]);

    // P1 never casts Shockwave; all phases respect the no-3-in-a-row rule.
    const p1Many = castAbilities("R9W4TC", "n6-0", 1600, 1600, 20);
    expect(p1Many).not.toContain("shockwave");
    const p3Many = castAbilities("R9W4TC", "n6-0", 400, 1600, 20);
    expect(p3Many).toContain("shockwave");
    for (const sequence of [p1Many, p2, p3Many]) {
      for (let i = 2; i < sequence.length; i += 1) {
        expect(sequence[i] === sequence[i - 1] && sequence[i] === sequence[i - 2]).toBe(false);
      }
    }
    // Repeatability: a fresh run converges on the same sequence.
    expect(castAbilities("R9W4TC", "n6-0", 400, 1600, 20)).toEqual(p3Many);
  });
});

describe("The Long Night abilities", () => {
  it("telegraphs Stomp 20 ticks before impact and damages standing players within 3.8", () => {
    const geometry = geometryOf();
    let boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "stomp_windup",
      ability: "stomp",
      windupTicksRemaining: 20,
      anchorX: 0,
      anchorZ: 5,
      targetId: 1,
    };
    let actors: CombatActor[] = [
      actor(100, "long_night", 0, 0),
      actor(1, "player", 0, 5),
      actor(2, "player", 0, 6.5),
      actor(3, "player", 0, 9),
      actor(4, "player", 0, 5, { status: "downed", hp: 0 }),
      actor(5, "player", 0, 4, { invulnerableTicks: 1 }),
    ];
    let impactTick = -1;
    let impactEvents: ReturnType<typeof stepBossAi>["events"] = [];
    for (let tick = 0; tick <= 20; tick += 1) {
      const result = runBossAi(boss, actors, geometry, tick);
      boss = result.boss;
      actors = sorted(result.actors);
      if (result.events.some((e) => e.type === "boss_stomp_impact")) {
        impactTick = tick;
        impactEvents = result.events;
        break;
      }
    }
    expect(impactTick).toBe(19);
    expect(impactEvents).toContainEqual({
      type: "boss_stomp_impact",
      enemyId: 100,
      x: 0,
      z: 5,
      radius: 3.8,
      playerIds: [1, 2],
    });
    expect(impactEvents.filter((e) => e.type === "melee_hit")).toEqual([
      { type: "melee_hit", enemyId: 100, targetId: 1, damage: 24, x: 0, z: 5 },
      { type: "melee_hit", enemyId: 100, targetId: 2, damage: 24, x: 0, z: 6.5 },
    ]);
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 76, kbX: 9, kbZ: 0 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ hp: 76, kbX: 0, kbZ: 9 });
    expect(actors.find((a) => a.id === 3)).toMatchObject({ hp: 100, kbX: 0, kbZ: 0 });
    expect(actors.find((a) => a.id === 4)).toMatchObject({ status: "downed", hp: 0 });
    expect(actors.find((a) => a.id === 5)).toMatchObject({ hp: 100 });
    expect(boss).toMatchObject({
      fsmPhase: "approach",
      ability: null,
      windupTicksRemaining: 0,
      cooldownTicks: 90,
    });
  });

  it("fires a Volley fan toward the target's live position with 6 orbs (8 in P3), speed 6, 12 dmg, ttl 80", () => {
    const geometry = geometryOf();
    let boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "volley_windup",
      ability: "volley",
      windupTicksRemaining: 14,
      anchorX: 0,
      anchorZ: 5,
      targetId: 1,
      hpPhase: 1,
    };
    let actors: CombatActor[] = [actor(100, "long_night", 0, 0), actor(1, "player", 0, 5)];
    let fired: ReturnType<typeof stepBossAi> | null = null;
    let fireTick = -1;
    for (let tick = 0; tick <= 14; tick += 1) {
      // Target sidesteps to +x before the shot; the fan should aim at its live position.
      if (tick === 5) {
        actors = actors.map((a) => (a.id === 1 ? { ...a, x: 5, z: 0 } : a));
      }
      const result = runBossAi(boss, actors, geometry, tick, { nextProjectileId: 1 });
      boss = result.boss;
      actors = sorted(result.actors);
      if (result.events.some((e) => e.type === "boss_volley")) {
        fired = result;
        fireTick = tick;
        break;
      }
    }
    expect(fireTick).toBe(13);
    if (!fired) throw new Error("expected volley fire");
    expect(fired.events.find((e) => e.type === "boss_volley")).toEqual({
      type: "boss_volley",
      enemyId: 100,
      x: 0,
      z: 0,
      orbCount: 6,
      targetX: 5,
      targetZ: 0,
    });
    expect(fired.projectileSpawns).toHaveLength(6);
    expect(fired.nextProjectileId).toBe(7);
    expect(fired.events.filter((e) => e.type === "orb_spawn")).toHaveLength(6);
    const centerAngle = 0; // +x
    const spread = (60 * Math.PI) / 180;
    for (let i = 0; i < 6; i += 1) {
      const orb = fired.projectileSpawns[i];
      expect(orb).toMatchObject({
        id: i + 1,
        ownerId: 100,
        kind: "boss",
        damage: 12,
        radius: 0.25,
        ttlTicks: 80,
      });
      if (!orb) continue;
      expect(Math.hypot(orb.vx, orb.vz)).toBeCloseTo(6, 10);
      const expectedAngle = centerAngle - spread / 2 + (spread * i) / 5;
      const actualAngle = Math.atan2(orb.vz, orb.vx);
      expect(Math.cos(actualAngle - expectedAngle)).toBeCloseTo(1, 10);
      expect(Math.sin(actualAngle - expectedAngle)).toBeCloseTo(0, 10);
    }
    expect(boss).toMatchObject({
      fsmPhase: "approach",
      ability: null,
      cooldownTicks: 90,
    });

    // P3 launches 8 orbs; fallback to anchor when the target is downed.
    let p3Boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "volley_windup",
      ability: "volley",
      windupTicksRemaining: 1,
      anchorX: 0,
      anchorZ: 5,
      targetId: 1,
      hpPhase: 3,
    };
    const p3Actors: CombatActor[] = [
      actor(100, "long_night", 0, 0, { hp: 400, maxHp: 1600 }),
      actor(1, "player", 0, 5, { status: "downed", hp: 0 }),
    ];
    const p3Result = runBossAi(p3Boss, p3Actors, geometry, 0, { nextProjectileId: 10 });
    p3Boss = p3Result.boss;
    expect(p3Result.events.find((e) => e.type === "boss_volley")).toMatchObject({
      orbCount: 8,
      targetX: 0,
      targetZ: 5,
    });
    expect(p3Result.projectileSpawns).toHaveLength(8);
    expect(p3Result.projectileSpawns.map((p) => p.id)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(p3Boss.cooldownTicks).toBe(64);

    // Cap 64: with 60 active, only 4 orbs spawn.
    const capped = runBossAi(
      {
        ...createBossRuntime(100),
        fsmPhase: "volley_windup",
        ability: "volley",
        windupTicksRemaining: 1,
        anchorX: 0,
        anchorZ: 5,
        targetId: 1,
      },
      [actor(100, "long_night", 0, 0), actor(1, "player", 0, 5)],
      geometry,
      0,
      { activeProjectileCount: 60, nextProjectileId: 40 },
    );
    expect(capped.projectileSpawns).toHaveLength(4);
    expect(capped.nextProjectileId).toBe(44);
    expect(capped.events.find((e) => e.type === "boss_volley")).toMatchObject({ orbCount: 4 });
  });

  it("expands Shockwave over 10 ticks from 2.5 to 8.5 at 12 u/s, hitting each standing player once unless i-framed", () => {
    const geometry = geometryOf();
    let boss: BossRuntimeState = {
      ...createBossRuntime(100),
      fsmPhase: "shockwave_windup",
      ability: "shockwave",
      windupTicksRemaining: 16,
      anchorX: 0,
      anchorZ: 0,
      hpPhase: 1,
    };
    let actors: CombatActor[] = [
      actor(100, "long_night", 0, 0, { hp: 800, maxHp: 1600 }), // P2 => cooldown 80
      actor(1, "player", 3.2, 0),
      actor(2, "player", 0, 6),
      actor(3, "player", 0, 9.5),
      actor(4, "player", -3.2, 0, { invulnerableTicks: 1 }),
    ];
    const ticks: {
      tick: number;
      radius: number;
      playerIds: readonly number[];
      events: ReturnType<typeof stepBossAi>["events"];
    }[] = [];
    let finishedTick = -1;
    for (let tick = 0; tick <= 40; tick += 1) {
      const result = runBossAi(boss, actors, geometry, tick);
      boss = result.boss;
      actors = sorted(result.actors);
      const tickEvent = result.events.find((e) => e.type === "boss_shockwave_tick");
      if (tickEvent && tickEvent.type === "boss_shockwave_tick") {
        ticks.push({
          tick,
          radius: tickEvent.radius,
          playerIds: tickEvent.playerIds,
          events: result.events,
        });
      }
      // Once frame 0 has passed, clear i-frames to prove the ring consumed player 4's id once.
      if (tick >= 15) {
        actors = actors.map((a) => (a.id === 4 ? { ...a, invulnerableTicks: 0 } : a));
      }
      if (result.events.some((e) => e.type === "boss_phase")) {
        expect(boss.hpPhase).toBe(2);
      }
      if (boss.fsmPhase === "approach" && finishedTick < 0 && ticks.length > 0) {
        finishedTick = tick;
        break;
      }
    }
    expect(ticks).toHaveLength(10);
    expect(ticks[0]?.tick).toBe(15);
    expect(ticks[0]?.radius).toBeCloseTo(2.5 + 12 * 0.05, 10);
    expect(ticks[9]?.radius).toBeCloseTo(8.5, 10);
    for (let i = 1; i < ticks.length; i += 1) {
      expect((ticks[i]?.radius ?? 0) - (ticks[i - 1]?.radius ?? 0)).toBeCloseTo(12 * 0.05, 10);
    }
    expect(ticks[0]?.playerIds).toEqual([1, 4]);
    expect(ticks[5]?.playerIds).toEqual([2]);
    expect(ticks.flatMap((entry) => [...entry.playerIds]).filter((id) => id === 1)).toHaveLength(1);
    expect(ticks.flatMap((entry) => [...entry.playerIds]).filter((id) => id === 2)).toHaveLength(1);
    expect(ticks[0]?.events).toContainEqual({
      type: "melee_hit",
      enemyId: 100,
      targetId: 1,
      damage: 16,
      x: 3.2,
      z: 0,
    });
    // Frame 0 handles both ids: 1 takes damage, 4 is i-framed and consumed without damage.
    expect(ticks[0]?.events.filter((e) => e.type === "melee_hit")).toHaveLength(1);
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 84, kbX: 6, kbZ: 0 });
    expect(actors.find((a) => a.id === 2)).toMatchObject({ hp: 84, kbX: 0, kbZ: 6 });
    expect(actors.find((a) => a.id === 3)).toMatchObject({ hp: 100, kbX: 0, kbZ: 0 });
    expect(actors.find((a) => a.id === 4)).toMatchObject({ hp: 100 });
    expect(finishedTick).toBe(24);
    expect(boss).toMatchObject({
      fsmPhase: "approach",
      ability: null,
      cooldownTicks: 80,
      hpPhase: 2,
    });
  });

  it("telegraphs Shockwave and Stomp at cast start and stands still during windups", () => {
    const geometry = geometryOf(60, 60, []);
    // P1 n6-0 picks Stomp on the first cast toward the target's windup-start position.
    const p1 = runBossAi(
      { ...createBossRuntime(100), cooldownTicks: 0 },
      [actor(100, "long_night", 0, 0), actor(1, "player", 0, 5)],
      geometry,
      0,
      { runSeed: "K7M2QX", nodeId: "n6-0" },
    );
    expect(p1.boss).toMatchObject({ ability: "stomp", fsmPhase: "stomp_windup" });
    expect(p1.events.find((e) => e.type === "boss_stomp_telegraph")).toEqual({
      type: "boss_stomp_telegraph",
      enemyId: 100,
      x: 0,
      z: 5,
      radius: 3.8,
      endTick: 20,
    });
    const p1Actor = p1.actors.find((a) => a.id === 100);
    expect(p1Actor).toMatchObject({ x: 0, z: 0 });

    // M3PX8Z P3 at castIndex 1 rolls Shockwave on the `boss` stream.
    const shockwave = runBossAi(
      { ...createBossRuntime(100), castIndex: 1, hpPhase: 3 },
      [actor(100, "long_night", 0, 0, { hp: 400, maxHp: 1600 }), actor(1, "player", 0, 5)],
      geometry,
      0,
      { runSeed: "M3PX8Z", nodeId: "n6-0" },
    );
    expect(shockwave.boss).toMatchObject({ ability: "shockwave", fsmPhase: "shockwave_windup" });
    expect(shockwave.events.find((e) => e.type === "boss_shockwave_telegraph")).toEqual({
      type: "boss_shockwave_telegraph",
      enemyId: 100,
      x: 0,
      z: 0,
      startRadius: 2.5,
      endRadius: 8.5,
      endTick: 16,
    });
    expect(shockwave.actors.find((a) => a.id === 100)).toMatchObject({ x: 0, z: 0 });
  });
});

describe("boss room integration", () => {
  it("queues add waves through edge portals with 1.2 s telegraphs, respects pending, and materializes adds", () => {
    let state = activate(
      makeBossRoom({
        players: [{ id: 1, x: 0, z: -10, hp: 100_000, maxHp: 100_000 }],
        bossSpawn: { x: 0, z: 0 },
        portals: [
          { x: 6, z: 0 },
          { x: -6, z: 0 },
        ],
      }),
    ).state;
    const bossEnemy = state.enemies.find((e) => e.actor.id === 100);
    if (!bossEnemy) throw new Error("missing boss");
    state = {
      ...state,
      enemies: state.enemies.map((e) =>
        e.actor.id === 100 ? { ...e, actor: { ...e.actor, hp: 1056, maxHp: 1600 } } : e,
      ),
      boss: { ...bossOf(state), cooldownTicks: 999 },
    };
    const first = stepRoom(state, new Map());
    expect(first.events).toContainEqual({
      type: "boss_phase",
      enemyId: 100,
      phase: 2,
      x: 0,
      z: 0,
    });
    expect(first.events).toContainEqual({
      type: "spawn_telegraph",
      portal: 0,
      x: 6,
      z: 0,
      endTick: 24,
      count: 4,
    });
    expect(first.events).toContainEqual({
      type: "boss_summon",
      enemyId: 100,
      portal: 0,
      x: 6,
      z: 0,
      count: 4,
      waveIndex: 0,
      endTick: 24,
    });
    expect(first.state.pendingSpawns).toHaveLength(1);
    expect(first.state.pendingSpawns[0]).toMatchObject({
      portal: 0,
      readyTick: 24,
      focus: "players",
    });
    expect(first.state.enemies).toHaveLength(1); // boss only before telegraph finishes

    let current = first.state;
    let spawnEvents: RoomStepResult["events"][number][] = [];
    for (let tick = 1; tick <= 24; tick += 1) {
      const result = stepRoom(current, new Map());
      current = result.state;
      spawnEvents = result.events.filter((e) => e.type === "spawn");
    }
    expect(spawnEvents).toHaveLength(4);
    expect(current.pendingSpawns).toEqual([]);
    for (const event of spawnEvents) {
      expect(event).toMatchObject({ type: "spawn", x: 6, z: 0, portal: 0 });
    }
    const adds = current.enemies.filter((e) => e.actor.id !== 100);
    expect(adds).toHaveLength(4);
    expect(adds.filter((e) => e.actor.kind === "gloomling")).toHaveLength(2);
    expect(adds.filter((e) => e.actor.kind === "skitter")).toHaveLength(2);
  });

  it("ends the room immediately on boss death, emits boss_death before room_clear, dissolves adds/projectiles, and yields no reward", () => {
    let room = makeBossRoom({
      players: [{ id: 1, x: 0, z: -3, hp: 50, maxHp: 100 }],
      bossSpawn: { x: 0, z: 0 },
    });
    const active = activate(room).state;
    const bossEnemy = active.enemies.find((e) => e.actor.id === 100);
    if (!bossEnemy) throw new Error("missing boss");
    const curved: RoomState = {
      ...active,
      enemies: active.enemies.map((e) =>
        e.actor.id === 100 ? { ...e, actor: { ...e.actor, hp: 1 } } : e,
      ),
      projectiles: [
        {
          id: 50,
          ownerId: 100,
          kind: "boss",
          x: 10,
          z: 10,
          vx: 0,
          vz: 0,
          radius: 0.25,
          damage: 12,
          ttlTicks: 80,
        },
      ],
    };
    const result = stepRoom(
      curved,
      new Map([[1, frame({ aimX: 0, aimY: 1, fire: true, viewTick: curved.activeTick })]]),
    );
    const types = result.events.map((e) => e.type);
    expect(types).toContain("hit");
    expect(types).toContain("kill");
    expect(types).toContain("boss_death");
    expect(types).toContain("room_clear");
    expect(types.indexOf("boss_death")).toBeLessThan(types.indexOf("room_clear"));
    expect(result.events).toContainEqual({
      type: "boss_death",
      enemyId: 100,
      x: 0,
      z: 0,
    });
    expect(result.events).toContainEqual({ type: "room_clear", roomType: "boss", tick: 40 });
    expect(result.state.phase).toBe("cleared");
    expect(result.state.enemies).toEqual([]);
    expect(result.state.projectiles).toEqual([]);
    expect(result.state.boss).toBeNull();
    expect(result.state.stats.team.kills).toBe(1);
    expect(result.state.players[0]?.actor.hp).toBe(65);
    expect(generateBoonOffer(result.state.seed, result.state.nodeId, "boss", {})).toEqual([]);

    room = result.state;
    for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) room = stepRoom(room, new Map()).state;
    expect(room.done).toBe(true);
  });

  it("fails by wipe while the boss is alive", () => {
    const active = activate(
      makeBossRoom({
        players: [{ id: 1, x: 0, z: -8, hp: 1, maxHp: 100 }],
        bossSpawn: { x: 0, z: 0 },
      }),
    ).state;
    // Drop the player directly via a lethal contact setup to assert wipe failure precedence.
    const downed: RoomState = {
      ...active,
      players: active.players.map((p) => ({
        ...p,
        actor: { ...p.actor, status: "downed", hp: 0, solid: true },
      })),
    };
    const result = stepRoom(downed, new Map());
    expect(result.state.phase).toBe("failed");
    expect(result.events.some((e) => e.type === "room_failed" && e.reason === "wipe")).toBe(true);
  });
});
