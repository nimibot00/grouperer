import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type { CombatActor, CreateActorOptions, EnemyProjectile } from "../src/index.js";
import {
  addEnemyProjectile,
  createCombatActor,
  createHearth,
  MAX_ENEMY_PROJECTILES,
  stepEnemyProjectiles,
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

const orb = (patch: Partial<EnemyProjectile> = {}): EnemyProjectile => ({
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
  ...patch,
});

function run(
  projectiles: EnemyProjectile[],
  actors: CombatActor[] = [],
  geometry: StaticGeometry = open,
  hearth = null as ReturnType<typeof createHearth> | null,
) {
  let currentProjectiles = projectiles;
  let currentActors = actors;
  let currentHearth = hearth;
  const events = [];
  for (let i = 0; i < 400; i += 1) {
    const result = stepEnemyProjectiles({
      projectiles: currentProjectiles,
      actors: currentActors,
      geometry,
      hearth: currentHearth,
    });
    currentProjectiles = result.projectiles;
    currentActors = result.actors;
    currentHearth = result.hearth;
    events.push(...result.events);
    if (currentProjectiles.length === 0) break;
  }
  return { projectiles: currentProjectiles, actors: currentActors, hearth: currentHearth, events };
}

describe("projectile helpers", () => {
  it("enforces the 64 projectile cap", () => {
    expect(MAX_ENEMY_PROJECTILES).toBe(64);
    const base = Array.from({ length: 63 }, (_, i) => orb({ id: i + 1 }));
    const sixtyFourth = addEnemyProjectile(base, orb({ id: 64 }));
    expect(sixtyFourth.added?.id).toBe(64);
    expect(sixtyFourth.projectiles).toHaveLength(64);
    const rejected = addEnemyProjectile(sixtyFourth.projectiles, orb({ id: 65 }));
    expect(rejected.added).toBeNull();
    expect(rejected.projectiles).toHaveLength(64);
  });
});

describe("stepEnemyProjectiles", () => {
  it("moves orbs at their velocity each tick and expires after 80 ticks", () => {
    let projectiles = [orb({ id: 1, vx: 7, vz: 0 })];
    for (let tick = 1; tick <= 79; tick += 1) {
      const result = stepEnemyProjectiles({
        projectiles,
        actors: [],
        geometry: { bounds: { halfW: 100, halfD: 100 }, circles: [] },
        hearth: null,
      });
      expect(result.projectiles).toHaveLength(1);
      const p = result.projectiles[0];
      expect(p?.x).toBeCloseTo(0.35 * tick, 10);
      expect(p?.z).toBe(0);
      expect(p?.ttlTicks).toBe(80 - tick);
      projectiles = result.projectiles;
    }
    const expired = stepEnemyProjectiles({
      projectiles,
      actors: [],
      geometry: { bounds: { halfW: 100, halfD: 100 }, circles: [] },
      hearth: null,
    });
    expect(expired.projectiles).toEqual([]);
    expect(expired.events).toEqual([]);
  });

  it("is destroyed by a static circle, emitting orb_hit_world at the expanded surface", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 3, z: 0, r: 0.8 }],
    };
    // Expanded radius 1.02 -> collision at x = 1.98, reached on the 6th tick (0.35/tick).
    const result = run([orb()], [], geometry);
    expect(result.projectiles).toEqual([]);
    expect(result.events).toHaveLength(1);
    const hit = result.events[0];
    expect(hit).toMatchObject({ type: "orb_hit_world", projectileId: 1, ownerId: 100 });
    if (hit?.type === "orb_hit_world") {
      expect(hit.x).toBeCloseTo(1.98, 6);
      expect(hit.z).toBeCloseTo(0, 10);
    }
  });

  it("is destroyed by room bounds", () => {
    const geometry: StaticGeometry = { bounds: { halfW: 10, halfD: 10 }, circles: [] };
    const result = run([orb({ x: 8, vx: 7 })], [], geometry);
    expect(result.events).toEqual([
      expect.objectContaining({ type: "orb_hit_world", projectileId: 1 }),
    ]);
    const hit = result.events[0];
    if (hit?.type === "orb_hit_world") expect(hit.x).toBeCloseTo(10 - 0.22, 6);
  });

  it("hits the first standing player, consumes the orb, and spares the player behind", () => {
    const result = run([orb()], [player(1, 3, 0), player(2, 6, 0)]);
    expect(result.projectiles).toEqual([]);
    expect(result.actors.find((a) => a.id === 1)).toMatchObject({
      hp: 88,
      invulnerableTicks: 7,
      status: "up",
    });
    expect(result.actors.find((a) => a.id === 2)).toMatchObject({ hp: 100, invulnerableTicks: 0 });
    expect(result.events).toHaveLength(1);
    const hit = result.events[0];
    expect(hit).toMatchObject({
      type: "orb_hit_player",
      projectileId: 1,
      ownerId: 100,
      targetId: 1,
      damage: 12,
    });
    if (hit?.type === "orb_hit_player") expect(hit.x).toBeCloseTo(3 - 0.77, 6);
  });

  it("is consumed for 0 damage by an i-framed standing player and emits orb_blocked", () => {
    const result = run([orb()], [player(1, 3, 0, { invulnerableTicks: 5 })]);
    expect(result.actors.find((a) => a.id === 1)).toMatchObject({
      hp: 100,
      invulnerableTicks: 5,
    });
    expect(result.events).toEqual([
      expect.objectContaining({ type: "orb_blocked", projectileId: 1, targetId: 1 }),
    ]);
  });

  it("passes through downed and out players without blocking or damage", () => {
    const result = run(
      [orb()],
      [
        player(1, 2, 0, { status: "downed", hp: 0 }),
        player(2, 4, 0, { status: "out", hp: 0 }),
        player(3, 6, 0),
      ],
    );
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_player", targetId: 3 });
    expect(result.actors.find((a) => a.id === 1)?.hp).toBe(0);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(0);
    expect(result.actors.find((a) => a.id === 3)?.hp).toBe(88);
  });

  it("passes through enemy actors", () => {
    const result = run([orb()], [enemy(100, "gloomling", 3, 0), player(1, 6, 0)]);
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(30);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_player", targetId: 1 });
  });

  it("is destroyed by a static circle before reaching a player behind it", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 2, z: 0, r: 0.5 }],
    };
    const result = run([orb()], [player(1, 5, 0)], geometry);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_world" });
    expect(result.actors.find((a) => a.id === 1)?.hp).toBe(100);
  });

  it("damages the Hearth when the Hearth static circle is part of room geometry (B-024)", () => {
    const hearth = createHearth(4, 0);
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: hearth.x, z: hearth.z, r: hearth.radius }],
    };
    const result = run([orb()], [], geometry, hearth);
    expect(result.hearth?.hp).toBe(168);
    expect(result.events).toEqual([
      expect.objectContaining({
        type: "orb_hit_hearth",
        projectileId: 1,
        ownerId: 100,
        damage: 12,
      }),
    ]);
    expect(result.events.some((e) => e.type === "orb_hit_world")).toBe(false);
  });

  it("damages the Hearth for 12 and consumes the orb", () => {
    const hearth = createHearth(4, 0);
    const result = run([orb()], [], open, hearth);
    expect(result.hearth?.hp).toBe(168);
    expect(result.events).toEqual([
      expect.objectContaining({
        type: "orb_hit_hearth",
        projectileId: 1,
        ownerId: 100,
        damage: 12,
      }),
    ]);
    const hit = result.events[0];
    if (hit?.type === "orb_hit_hearth") expect(hit.x).toBeCloseTo(4 - 1.1 - 0.22, 6);
  });

  it("hits a standing player before the Hearth when the player is in front", () => {
    const hearth = createHearth(4, 0);
    const result = run([orb()], [player(1, 2, 0)], open, hearth);
    expect(result.hearth?.hp).toBe(180);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_player", targetId: 1 });
  });

  it("hits the closest player in ascending id order when two are touched at the same point", () => {
    const result = run([orb()], [player(2, 3, 0), player(1, 3, 0)]);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_player", targetId: 1 });
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(100);
  });

  it("only applies the first collision to the front player when the orb sweeps through its path", () => {
    // orb starts at x=2.0 moving 7 u/s: crosses player 1's edge at x=2.23 before player 2.
    const result = run([orb({ x: 2.0 })], [player(1, 3.0, 0), player(2, 3.2, 0)]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ type: "orb_hit_player", targetId: 1 });
    expect(result.actors.find((a) => a.id === 1)?.hp).toBe(88);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(100);
  });

  it("processes projectiles deterministically by id regardless of input order", () => {
    const inputs = [orb({ id: 3, x: 1 }), orb({ id: 1, x: 0 }), orb({ id: 2, x: 0.5 })];
    const actors = [player(1, 6, 0)];
    const a = stepEnemyProjectiles({ projectiles: inputs, actors, geometry: open, hearth: null });
    const b = stepEnemyProjectiles({
      projectiles: [...inputs].reverse(),
      actors: [...actors].reverse(),
      geometry: open,
      hearth: null,
    });
    expect(a).toEqual(b);
  });
});
