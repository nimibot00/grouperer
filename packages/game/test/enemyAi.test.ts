import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type {
  CombatActor,
  CreateActorOptions,
  EnemyBrain,
  EnemyProjectile,
  HearthState,
} from "../src/index.js";
import {
  BULWARK_CONFIG,
  createCombatActor,
  createEnemyBrain,
  createHearth,
  HEARTH_TARGET_ID,
  hasLineOfSight,
  SPITTER_CONFIG,
  stepEnemyAi,
} from "../src/index.js";

const open: StaticGeometry = { bounds: { halfW: 20, halfD: 20 }, circles: [] };

const player = (id: number, x: number, z: number, patch: Partial<CreateActorOptions> = {}) =>
  createCombatActor({ id, kind: "player", x, z, ...patch });
const enemy = (
  id: number,
  kind: CreateActorOptions["kind"],
  x: number,
  z: number,
  patch: Partial<CreateActorOptions> = {},
) => createCombatActor({ id, kind, x, z, ...patch });

interface Sim {
  actors: CombatActor[];
  brains: EnemyBrain[];
  hearth: HearthState | null;
  tick: number;
  projectiles: EnemyProjectile[];
  nextProjectileId: number;
  initialProjectileCount: number;
}

function makeSim(
  actors: CombatActor[],
  brains: EnemyBrain[],
  options: {
    hearth?: HearthState | null;
    nextProjectileId?: number;
    initialProjectileCount?: number;
  } = {},
): Sim {
  return {
    actors,
    brains,
    hearth: options.hearth ?? null,
    tick: 0,
    projectiles: [],
    nextProjectileId: options.nextProjectileId ?? 1,
    initialProjectileCount: options.initialProjectileCount ?? 0,
  };
}

function step(sim: Sim, geometry: StaticGeometry = open) {
  const result = stepEnemyAi({
    actors: sim.actors,
    brains: sim.brains,
    geometry,
    tick: sim.tick,
    hearth: sim.hearth,
    activeProjectileCount: sim.initialProjectileCount + sim.projectiles.length,
    nextProjectileId: sim.nextProjectileId,
  });
  const tick = sim.tick;
  sim.actors = result.actors;
  sim.brains = result.brains;
  sim.hearth = result.hearth;
  sim.projectiles.push(...result.projectileSpawns);
  sim.nextProjectileId = result.nextProjectileId;
  sim.tick += 1;
  return { tick, result };
}

function brainOf(sim: Sim, id: number): EnemyBrain {
  const brain = sim.brains.find((b) => b.id === id);
  if (!brain) throw new Error(`missing brain ${id}`);
  return brain;
}

function actorOf(sim: Sim, id: number): CombatActor {
  const actor = sim.actors.find((a) => a.id === id);
  if (!actor) throw new Error(`missing actor ${id}`);
  return actor;
}

function clearInvuln(sim: Sim): void {
  sim.actors = sim.actors.map((a) => (a.faction === "player" ? { ...a, invulnerableTicks: 0 } : a));
}

describe("hasLineOfSight", () => {
  it("is blocked by static circles between the endpoints only", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 4, z: 0, r: 0.8 }],
    };
    expect(hasLineOfSight(0, 0, 8, 0, geometry)).toBe(false);
    expect(hasLineOfSight(0, 0, 8, 3, geometry)).toBe(true);
    expect(hasLineOfSight(5, 0, 8, 0, geometry)).toBe(true);
    expect(hasLineOfSight(0, 0, 3, 0, geometry)).toBe(true);
    expect(hasLineOfSight(0, 0, 0, 0, geometry)).toBe(true);
    expect(hasLineOfSight(0, 0, 8, 0, open)).toBe(true);
  });
});

describe("Gloomling AI", () => {
  const setup = (playerPos: [number, number] = [1.3, 0], patch: Partial<CreateActorOptions> = {}) =>
    makeSim(
      [player(1, playerPos[0], playerPos[1], patch), enemy(100, "gloomling", 0, 0)],
      [createEnemyBrain(100)],
    );

  it("approaches the nearest standing player at 2.9 u/s and faces them", () => {
    const sim = makeSim(
      [
        player(1, 1.3, 0, { status: "downed", hp: 0 }),
        player(2, 10, 0),
        player(3, 4, 0),
        enemy(100, "gloomling", 0, 0),
      ],
      [createEnemyBrain(100)],
    );
    const { result } = step(sim);
    const gloomling = actorOf(sim, 100);
    expect(gloomling.x).toBeCloseTo(2.9 * 0.05, 12);
    expect(gloomling.z).toBeCloseTo(0, 12);
    expect(gloomling.facingX).toBeCloseTo(1, 12);
    expect(gloomling.facingZ).toBeCloseTo(0, 12);
    // Nearest standing player is id 3 at (4,0) (dist 4) vs id 2 at 10.
    expect(brainOf(sim, 100).targetId).toBe(3);
    expect(result.events).toEqual([]);
  });

  it("prefers the nearest player and breaks distance ties by lowest id", () => {
    const sim = makeSim(
      [player(1, 5, 0), player(2, 3, 0), player(4, -3, 0), enemy(100, "gloomling", 0, 0)],
      [createEnemyBrain(100)],
    );
    step(sim);
    expect(brainOf(sim, 100).targetId).toBe(2); // (3,0) vs (4,-3): dist 3 beats 5
    const tie = makeSim(
      [player(3, 1.3, 0), player(2, -1.3, 0), enemy(100, "gloomling", 0, 0)],
      [createEnemyBrain(100)],
    );
    step(tie);
    expect(brainOf(tie, 100).targetId).toBe(2);
  });

  it("is idle when no standing player exists", () => {
    const sim = makeSim(
      [
        player(1, 1.3, 0, { status: "downed", hp: 0 }),
        player(2, 1.3, 0, { status: "out", hp: 0 }),
        enemy(100, "gloomling", 0, 0),
      ],
      [createEnemyBrain(100)],
    );
    for (let i = 0; i < 10; i += 1) step(sim);
    expect(actorOf(sim, 100)).toMatchObject({ x: 0, z: 0 });
    expect(brainOf(sim, 100)).toMatchObject({ phase: "approach", targetId: null });
  });

  it("windup 6 ticks -> strike 8 dmg -> recover 10 ticks timeline", () => {
    const sim = setup([1.3, 0]);
    // Tick 0: edge gap 0.2 <= 0.25 -> enters windup (remaining 6).
    expect(step(sim).result.events).toEqual([]);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "windup", windupTicks: 6, targetId: 1 });
    for (let i = 1; i <= 5; i += 1) {
      const { tick, result } = step(sim);
      expect(tick).toBe(i);
      expect(result.events).toEqual([]);
      expect(actorOf(sim, 1).hp).toBe(100);
      expect(brainOf(sim, 100).windupTicks).toBe(6 - i);
    }
    // Tick 6: strike.
    const strike = step(sim);
    expect(strike.tick).toBe(6);
    expect(actorOf(sim, 1)).toMatchObject({ hp: 92, status: "up", invulnerableTicks: 7 });
    expect(strike.result.events).toEqual([
      { type: "melee_hit", enemyId: 100, targetId: 1, damage: 8, x: 1.3, z: 0 },
    ]);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "recover", recoverTicks: 10 });
    // Ticks 7..15: recover 9..1.
    for (let i = 7; i <= 15; i += 1) {
      const { result } = step(sim);
      expect(result.events).toEqual([]);
      expect(brainOf(sim, 100)).toMatchObject({ phase: "recover", recoverTicks: 16 - i });
    }
    // Tick 16: recover reaches 0 -> approach.
    expect(step(sim).result.events).toEqual([]);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "approach", recoverTicks: 0 });
    // Tick 17: still in reach -> next windup starts.
    expect(step(sim).result.events).toEqual([]);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "windup", windupTicks: 6 });
  });

  it("re-checks target validity and reach at the strike tick (whiff)", () => {
    const moved = setup([1.3, 0]);
    step(moved);
    moved.actors = moved.actors.map((a) => (a.id === 1 ? { ...a, x: 5 } : a));
    for (let i = 1; i <= 6; i += 1) step(moved);
    expect(actorOf(moved, 1).hp).toBe(100);
    expect(brainOf(moved, 100).phase).toBe("recover");

    // Still inside reach + 0.25 slack: gap 0.4 at strike -> hits.
    const slack = setup([1.3, 0]);
    step(slack);
    slack.actors = slack.actors.map((a) => (a.id === 1 ? { ...a, x: 1.5 } : a));
    for (let i = 1; i <= 6; i += 1) step(slack);
    expect(actorOf(slack, 1).hp).toBe(92);

    // Downed during windup -> whiff.
    const downed = setup([1.3, 0]);
    step(downed);
    downed.actors = downed.actors.map((a) => (a.id === 1 ? { ...a, status: "downed", hp: 0 } : a));
    for (let i = 1; i <= 6; i += 1) step(downed);
    expect(actorOf(downed, 1).hp).toBe(0);
    expect(brainOf(downed, 100).phase).toBe("recover");
  });

  it("does not strike if it dies during windup", () => {
    const sim = setup([1.3, 0]);
    step(sim);
    sim.actors = sim.actors.map((a) =>
      a.id === 100 ? { ...a, hp: 0, status: "dead", solid: false } : a,
    );
    let events = 0;
    for (let i = 1; i <= 10; i += 1) events += step(sim).result.events.length;
    expect(events).toBe(0);
    expect(actorOf(sim, 1).hp).toBe(100);
  });

  it("suspends AI while launched", () => {
    const sim = setup([1.3, 0]);
    step(sim);
    sim.actors = sim.actors.map((a) =>
      a.id === 100 ? { ...a, launchedBy: 1, launchTicksRemaining: 10, kbX: 8 } : a,
    );
    for (let i = 0; i < 12; i += 1) {
      const { result } = step(sim);
      expect(result.events).toEqual([]);
    }
    expect(actorOf(sim, 1).hp).toBe(100);
    expect(actorOf(sim, 100)).toMatchObject({ x: 0, z: 0 });
    expect(brainOf(sim, 100)).toMatchObject({ phase: "windup", windupTicks: 6 });
  });

  it("focus hearth: approaches and strikes the Hearth for 6", () => {
    const hearth = createHearth(0, 0);
    const sim = makeSim(
      [player(1, 0, 8), enemy(100, "gloomling", -1.85, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    step(sim); // tick 0 windup
    expect(brainOf(sim, 100)).toMatchObject({
      phase: "windup",
      windupTicks: 6,
      targetId: HEARTH_TARGET_ID,
    });
    for (let i = 1; i <= 6; i += 1) step(sim);
    expect(sim.hearth?.hp).toBe(174);
  });
});

describe("Skitter AI", () => {
  it("approaches at 4.8 u/s, windup 4 -> 7 dmg -> recover 7", () => {
    const sim = makeSim([player(1, 1.0, 0), enemy(100, "skitter", 0, 0)], [createEnemyBrain(100)]);
    // gap = 1.0 - 0.42 - 0.55 = 0.03 <= 0.15 -> windup tick 0.
    step(sim);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "windup", windupTicks: 4 });
    for (let i = 1; i <= 3; i += 1) {
      expect(step(sim).result.events).toEqual([]);
    }
    const strike = step(sim);
    expect(strike.tick).toBe(4);
    expect(actorOf(sim, 1)).toMatchObject({ hp: 93, invulnerableTicks: 7 });
    expect(strike.result.events).toEqual([
      { type: "melee_hit", enemyId: 100, targetId: 1, damage: 7, x: 1.0, z: 0 },
    ]);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "recover", recoverTicks: 7 });
    for (let i = 5; i <= 11; i += 1) step(sim);
    expect(brainOf(sim, 100).phase).toBe("approach");
  });

  it("moves at 4.8 u/s toward a distant target", () => {
    const sim = makeSim([player(1, 10, 0), enemy(100, "skitter", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    expect(actorOf(sim, 100).x).toBeCloseTo(4.8 * 0.05, 12);
  });

  it("targets the Hearth in Defend even when a player is closer, and strikes for 7", () => {
    const hearth = createHearth(0, 0);
    const sim = makeSim(
      [player(1, -2, 0), enemy(100, "skitter", 1.52, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    // gap = 1.52 - 0.42 - 1.1 = 0.0 <= 0.15.
    step(sim);
    expect(brainOf(sim, 100).targetId).toBe(HEARTH_TARGET_ID);
    for (let i = 1; i <= 4; i += 1) step(sim);
    expect(sim.hearth?.hp).toBe(173);
    expect(actorOf(sim, 1).hp).toBe(100);
  });

  it("re-checks reach at strike (gap <= 0.15 + 0.25)", () => {
    const sim = makeSim([player(1, 1.0, 0), enemy(100, "skitter", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    // gap becomes 0.35 (= reach + 0.20) at strike: still hits.
    sim.actors = sim.actors.map((a) => (a.id === 1 ? { ...a, x: 1.32 } : a));
    for (let i = 1; i <= 4; i += 1) step(sim);
    expect(actorOf(sim, 1).hp).toBe(93);

    const whiff = makeSim(
      [player(1, 1.0, 0), enemy(100, "skitter", 0, 0)],
      [createEnemyBrain(100)],
    );
    step(whiff);
    whiff.actors = whiff.actors.map((a) => (a.id === 1 ? { ...a, x: 1.6 } : a));
    for (let i = 1; i <= 4; i += 1) step(whiff);
    expect(actorOf(whiff, 1).hp).toBe(100);
  });
});

describe("Spitter AI", () => {
  const spitterSim = (
    playerPos: [number, number] = [7, 0],
    options: {
      geometry?: StaticGeometry;
      brain?: Partial<Parameters<typeof createEnemyBrain>[1]>;
      hearth?: HearthState | null;
      initialProjectileCount?: number;
    } = {},
  ) =>
    makeSim(
      [player(1, playerPos[0], playerPos[1]), enemy(100, "spitter", 0, 0)],
      [createEnemyBrain(100, options.brain)],
      {
        hearth: options.hearth ?? null,
        ...(options.initialProjectileCount !== undefined
          ? { initialProjectileCount: options.initialProjectileCount }
          : {}),
      },
    );

  it("maintains range 6-10 u at 2.4 u/s", () => {
    const tooClose = spitterSim([3, 0], { brain: { attackCooldownTicks: 100 } });
    step(tooClose);
    expect(actorOf(tooClose, 100).x).toBeCloseTo(-2.4 * 0.05, 12);

    const tooFar = spitterSim([13, 0], { brain: { attackCooldownTicks: 100 } });
    step(tooFar);
    expect(actorOf(tooFar, 100).x).toBeCloseTo(2.4 * 0.05, 12);

    const inBand = spitterSim([8, 0], { brain: { attackCooldownTicks: 100 } });
    step(inBand);
    expect(actorOf(inBand, 100).x).toBe(0);
  });

  it("windup 12 ticks -> spawns orb at tick 12 along the locked direction", () => {
    const sim = spitterSim([7, 0]);
    step(sim); // tick 0 windup
    expect(brainOf(sim, 100)).toMatchObject({
      phase: "windup",
      windupTicks: SPITTER_CONFIG.windupTicks,
      targetId: 1,
      aimDirX: 1,
      aimDirZ: 0,
    });
    for (let i = 1; i <= 11; i += 1) {
      expect(step(sim).result.events).toEqual([]);
    }
    // Move the player during windup; the aim direction stays locked.
    sim.actors = sim.actors.map((a) => (a.id === 1 ? { ...a, z: 5 } : a));
    const fire = step(sim); // tick 12
    expect(fire.tick).toBe(12);
    expect(fire.result.events).toEqual([
      {
        type: "orb_spawn",
        projectileId: 1,
        ownerId: 100,
        kind: "spitter",
        x: 0,
        z: 0,
        vx: 7,
        vz: 0,
        ttlTicks: 80,
      },
    ]);
    expect(fire.result.projectileSpawns).toEqual([
      {
        id: 1,
        ownerId: 100,
        kind: "spitter",
        x: 0,
        z: 0,
        vx: 7,
        vz: 0,
        radius: 0.22,
        damage: 12,
        ttlTicks: 80,
      },
    ]);
    expect(brainOf(sim, 100)).toMatchObject({
      phase: "approach",
      windupTicks: 0,
      attackCooldownTicks: SPITTER_CONFIG.cooldownTicks,
    });
    expect(sim.nextProjectileId).toBe(2);
  });

  it("fires every 48 ticks when continuously eligible (cooldown measured from fire)", () => {
    const sim = spitterSim([7, 0]);
    const spawnTicks: number[] = [];
    for (let i = 0; i < 130; i += 1) {
      const { tick, result } = step(sim);
      if (result.events.some((e) => e.type === "orb_spawn")) spawnTicks.push(tick);
    }
    expect(spawnTicks).toEqual([12, 60, 108]);
  });

  it("requires target in 5-11 u and line of sight", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 3.5, z: 0, r: 0.8 }],
    };
    const blocked = spitterSim([7, 0]);
    for (let i = 0; i < 20; i += 1) {
      const { result } = step(blocked, geometry);
      expect(result.events).toEqual([]);
    }
    expect(brainOf(blocked, 100).phase).toBe("approach");
    expect(actorOf(blocked, 100).x).toBe(0); // in 6-10 band, stops

    // Blocked spitter at 8 u against a pillar off-axis still fires.
    const clear = spitterSim([8, 2], { geometry });
    for (let i = 0; i < 13; i += 1) step(clear, geometry);
    expect(brainOf(clear, 100).attackCooldownTicks).toBe(SPITTER_CONFIG.cooldownTicks);
  });

  it("does not start a windup before reaching attack range", () => {
    const sim = spitterSim([4.5, 0]);
    const first = step(sim);
    expect(brainOf(sim, 100).phase).toBe("approach");
    expect(first.result.events).toEqual([]);
    expect(actorOf(sim, 100).x).toBeCloseTo(-0.12, 12);
  });

  it("focus hearth shoots at the Hearth even with a closer player", () => {
    const hearth = createHearth(7, 0);
    const sim = makeSim(
      [player(1, 3, 0), enemy(100, "spitter", 0, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    step(sim);
    expect(brainOf(sim, 100)).toMatchObject({
      phase: "windup",
      targetId: HEARTH_TARGET_ID,
      aimDirX: 1,
      aimDirZ: 0,
    });
  });

  it("focus hearth ignores the Hearth's own static circle for LOS and fires (B-023)", () => {
    const hearth = createHearth(7, 0);
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 7, z: 0, r: 1.1 }],
    };
    const sim = makeSim(
      [player(1, 3, 0), enemy(100, "spitter", 0, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    const spawned: { tick: number; vx: number; vz: number }[] = [];
    for (let i = 0; i < 13; i += 1) {
      const { tick, result } = step(sim, geometry);
      if (spawned.length === 0 && result.projectileSpawns.length > 0) {
        const orb = result.projectileSpawns[0];
        if (orb) spawned.push({ tick, vx: orb.vx, vz: orb.vz });
      }
    }
    expect(spawned).toEqual([{ tick: 12, vx: 7, vz: 0 }]);
    expect(actorOf(sim, 1).hp).toBe(100); // still targeting the Hearth, not the closer player

    // A real intervening pillar still blocks LOS to the Hearth.
    const blockedGeometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [
        { x: 7, z: 0, r: 1.1 },
        { x: 3.5, z: 0, r: 0.8 },
      ],
    };
    const blocked = makeSim(
      [player(1, 3, 0), enemy(100, "spitter", 0, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    for (let i = 0; i < 15; i += 1) {
      const { result } = step(blocked, blockedGeometry);
      expect(result.projectileSpawns).toEqual([]);
    }
    expect(brainOf(blocked, 100).phase).toBe("approach");
  });

  it("players pack focus ignores the Hearth", () => {
    const hearth = createHearth(-5, 0);
    const sim = makeSim(
      [player(1, 7, 0), enemy(100, "spitter", 0, 0)],
      [createEnemyBrain(100, { focus: "players" })],
      { hearth },
    );
    step(sim);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "windup", targetId: 1 });
  });

  it("does not spawn if killed during windup", () => {
    const sim = spitterSim([7, 0]);
    step(sim);
    sim.actors = sim.actors.map((a) =>
      a.id === 100 ? { ...a, hp: 0, status: "dead", solid: false } : a,
    );
    let spawns = 0;
    for (let i = 1; i <= 20; i += 1) {
      spawns += step(sim).result.projectileSpawns.length;
    }
    expect(spawns).toBe(0);
    expect(sim.nextProjectileId).toBe(1);
  });

  it("enforces the 64 projectile cap without consuming ids", () => {
    const atCap = spitterSim([7, 0], { initialProjectileCount: 64 });
    const events: string[] = [];
    for (let i = 0; i < 13; i += 1) {
      const { result } = step(atCap);
      events.push(...result.events.map((e) => e.type));
    }
    expect(events).toEqual([]);
    expect(atCap.projectiles).toHaveLength(0);
    expect(atCap.nextProjectileId).toBe(1);
    expect(brainOf(atCap, 100).attackCooldownTicks).toBe(SPITTER_CONFIG.cooldownTicks);

    const oneSlot = spitterSim([7, 0], { initialProjectileCount: 63 });
    const ticks: number[] = [];
    for (let i = 0; i < 80; i += 1) {
      const { tick, result } = step(oneSlot);
      if (result.projectileSpawns.length > 0) ticks.push(tick);
    }
    // 63 existing + first orb = 64 -> the second shot at tick 60 is blocked.
    expect(ticks).toEqual([12]);
    expect(oneSlot.nextProjectileId).toBe(2);
  });
});

describe("Bulwark AI", () => {
  it("approaches at 1.7 u/s when out of slam reach", () => {
    const sim = makeSim([player(1, 6, 0), enemy(100, "bulwark", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    expect(actorOf(sim, 100).x).toBeCloseTo(1.7 * 0.05, 12);
    expect(brainOf(sim, 100).phase).toBe("approach");

    // Gap exactly 0.6 triggers (epsilon); gap 0.61 does not.
    const exact = makeSim(
      [player(1, 2.15, 0), enemy(100, "bulwark", 0, 0)],
      [createEnemyBrain(100)],
    );
    step(exact);
    expect(brainOf(exact, 100).phase).toBe("windup");
    const justOut = makeSim(
      [player(1, 2.16, 0), enemy(100, "bulwark", 0, 0)],
      [createEnemyBrain(100)],
    );
    step(justOut);
    expect(brainOf(justOut, 100).phase).toBe("approach");
  });

  it("slam timeline: telegraph at windup start, impact at +18, 20 dmg + 6 kb, recover 24, cooldown 56", () => {
    const sim = makeSim([player(1, 2.05, 0), enemy(100, "bulwark", 0, 0)], [createEnemyBrain(100)]);
    const start = step(sim); // tick 0
    expect(start.result.events).toEqual([
      {
        type: "slam_telegraph",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        endTick: 18,
      },
    ]);
    expect(brainOf(sim, 100)).toMatchObject({
      phase: "windup",
      windupTicks: 18,
      attackCooldownTicks: 56,
      anchorX: 0,
      anchorZ: 0,
      targetId: 1,
    });
    for (let i = 1; i <= 17; i += 1) {
      expect(step(sim).result.events).toEqual([]);
    }
    const impact = step(sim); // tick 18
    expect(impact.tick).toBe(18);
    expect(impact.result.events).toEqual([
      {
        type: "slam_impact",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        playerIds: [1],
        hearthHit: false,
      },
    ]);
    expect(actorOf(sim, 1)).toMatchObject({
      hp: 80,
      status: "up",
      invulnerableTicks: 7,
      kbX: 6,
      kbZ: 0,
    });
    expect(brainOf(sim, 100)).toMatchObject({ phase: "recover", recoverTicks: 24 });
    for (let i = 19; i <= 42; i += 1) step(sim);
    expect(brainOf(sim, 100)).toMatchObject({ phase: "approach", recoverTicks: 0 });

    // Inside slam reach but on cooldown: waits in place and does not slam.
    for (let i = 43; i <= 55; i += 1) {
      const { result } = step(sim);
      expect(result.events).toEqual([]);
      expect(actorOf(sim, 100).x).toBe(0);
    }
    clearInvuln(sim);
    const second = step(sim); // tick 56: cooldown elapsed from slam start
    expect(second.tick).toBe(56);
    expect(second.result.events).toEqual([
      {
        type: "slam_telegraph",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        endTick: 74,
      },
    ]);
    for (let i = 57; i <= 73; i += 1) step(sim);
    const secondImpact = step(sim);
    expect(secondImpact.tick).toBe(74);
    expect(secondImpact.result.events[0]).toMatchObject({
      type: "slam_impact",
      playerIds: [1],
    });
    expect(actorOf(sim, 1).hp).toBe(60);
  });

  it("hits all standing players centered within 3.2 u; ignores out, downed, and outside players", () => {
    const sim = makeSim(
      [
        player(1, 2.05, 0),
        player(2, 0, 3.2),
        player(3, 0, -3.3),
        player(4, 1, 1, { status: "downed", hp: 0 }),
        player(5, 1, -1, { status: "out", hp: 0 }),
        enemy(100, "bulwark", 0, 0),
      ],
      [createEnemyBrain(100)],
    );
    step(sim);
    for (let i = 1; i <= 18; i += 1) step(sim);
    const impact = sim.tick - 1;
    expect(impact).toBe(18);
    expect(sim.actors.find((a) => a.id === 1)?.hp).toBe(80);
    expect(sim.actors.find((a) => a.id === 2)?.hp).toBe(80);
    expect(sim.actors.find((a) => a.id === 3)?.hp).toBe(100);
    expect(sim.actors.find((a) => a.id === 4)?.hp).toBe(0);
    expect(sim.actors.find((a) => a.id === 5)?.hp).toBe(0);
    // Player 2 at (0,3.2): knockback away from anchor is +z.
    expect(sim.actors.find((a) => a.id === 2)?.kbZ).toBeCloseTo(6, 12);
    expect(sim.actors.find((a) => a.id === 2)?.kbX).toBeCloseTo(0, 12);
  });

  it("i-framed players take 0 damage and no knockback", () => {
    const sim = makeSim([player(1, 2.05, 0), enemy(100, "bulwark", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    sim.actors = sim.actors.map((a) => (a.id === 1 ? { ...a, invulnerableTicks: 3 } : a));
    const events: string[] = [];
    for (let i = 1; i <= 17; i += 1) events.push(...step(sim).result.events.map((e) => e.type));
    const impact = step(sim); // tick 18
    expect(actorOf(sim, 1)).toMatchObject({ hp: 100, kbX: 0, kbZ: 0, invulnerableTicks: 3 });
    expect(events).toEqual([]);
    expect(impact.result.events).toEqual([
      {
        type: "slam_impact",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        playerIds: [],
        hearthHit: false,
      },
    ]);
  });

  it("keeps the slam centered on the anchor captured at windup start", () => {
    const sim = makeSim([player(1, 2.05, 0), enemy(100, "bulwark", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    // Simulate a shove that pushes the Bulwark away during its windup.
    sim.actors = sim.actors.map((a) => (a.id === 100 ? { ...a, x: 8 } : a));
    for (let i = 1; i <= 17; i += 1) step(sim);
    const impact = step(sim);
    expect(actorOf(sim, 100).x).toBe(8);
    expect(impact.result.events).toEqual([
      {
        type: "slam_impact",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        playerIds: [1],
        hearthHit: false,
      },
    ]);
    expect(actorOf(sim, 1).hp).toBe(80);
  });

  it("focus hearth: only triggers when touching, and slam damages the Hearth for 18", () => {
    const hearth = createHearth(0, 0);
    const touching = makeSim(
      [player(1, 9, 9), enemy(100, "bulwark", 2.05, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth },
    );
    // gap = 2.05 - 1 - 1.1 = -0.05 <= 0 -> touching.
    step(touching);
    expect(brainOf(touching, 100)).toMatchObject({
      phase: "windup",
      targetId: HEARTH_TARGET_ID,
    });
    for (let i = 1; i <= 17; i += 1) step(touching);
    const impact = step(touching);
    expect(impact.tick).toBe(18);
    expect(impact.result.events).toEqual([
      {
        type: "hearth_damage",
        amount: 18,
        hp: 162,
        x: 0,
        z: 0,
        source: "bulwark",
      },
      {
        type: "slam_impact",
        enemyId: 100,
        x: 2.05,
        z: 0,
        radius: 3.2,
        playerIds: [],
        hearthHit: true,
      },
    ]);
    expect(touching.hearth?.hp).toBe(162);

    const notTouching = makeSim(
      [player(1, 9, 9), enemy(100, "bulwark", 2.25, 0)],
      [createEnemyBrain(100, { focus: "hearth" })],
      { hearth: createHearth(0, 0) },
    );
    // gap = 0.15 > 0 -> approaches at 1.7 u/s instead of slamming.
    step(notTouching);
    expect(brainOf(notTouching, 100).phase).toBe("approach");
    expect(actorOf(notTouching, 100).x).toBeCloseTo(2.25 - 1.7 * 0.05, 12);
  });

  it("does not hit a Hearth outside the slam circle", () => {
    const hearth = createHearth(0, 5);
    const sim = makeSim(
      [player(1, 2.05, 0), enemy(100, "bulwark", 0, 0)],
      [createEnemyBrain(100, { focus: "players" })],
      { hearth },
    );
    step(sim);
    const earlyEvents: string[] = [];
    for (let i = 1; i <= 17; i += 1)
      earlyEvents.push(...step(sim).result.events.map((e) => e.type));
    const impact = step(sim); // tick 18
    expect(sim.hearth?.hp).toBe(180);
    expect(earlyEvents).toEqual([]);
    expect(impact.result.events).toEqual([
      {
        type: "slam_impact",
        enemyId: 100,
        x: 0,
        z: 0,
        radius: 3.2,
        playerIds: [1],
        hearthHit: false,
      },
    ]);
  });

  it("does not slam if killed during windup", () => {
    const sim = makeSim([player(1, 2.05, 0), enemy(100, "bulwark", 0, 0)], [createEnemyBrain(100)]);
    step(sim);
    sim.actors = sim.actors.map((a) =>
      a.id === 100 ? { ...a, hp: 0, status: "dead", solid: false } : a,
    );
    for (let i = 1; i <= 30; i += 1) {
      expect(step(sim).result.events).toEqual([]);
    }
    expect(actorOf(sim, 1).hp).toBe(100);
    expect(BULWARK_CONFIG.slamCooldownTicks).toBe(56);
  });
});
