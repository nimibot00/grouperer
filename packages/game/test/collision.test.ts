import type { StaticGeometry } from "@grouperer/sim";
import { BRACE_MASS_MULT, BRACE_STILL_SPEED, BRACE_STILL_TICKS } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type { CreateActorOptions } from "../src/index.js";
import {
  clampKnockback,
  createCombatActor,
  decayKnockback,
  effectiveMass,
  isBraced,
  resolveActorCollisions,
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

describe("bracing and effective mass", () => {
  it("doubles effective mass only for braced, standing players", () => {
    expect(effectiveMass(player(1, 0, 0))).toBe(2);
    expect(effectiveMass(player(1, 0, 0, { braceTicks: BRACE_STILL_TICKS - 1 }))).toBe(2);
    expect(effectiveMass(player(1, 0, 0, { braceTicks: BRACE_STILL_TICKS }))).toBe(
      2 * BRACE_MASS_MULT,
    );
    expect(effectiveMass(player(1, 0, 0, { braceTicks: 20 }))).toBe(4);
    // Big Boots is included in baseMass before bracing: 2 * 1.6 = 3.2 -> braced 6.4.
    expect(effectiveMass(player(1, 0, 0, { baseMass: 3.2, braceTicks: 8 }))).toBeCloseTo(6.4, 10);
    // Downed/out/dead or enemy actors never brace.
    expect(isBraced(player(1, 0, 0, { status: "downed", braceTicks: 12 }))).toBe(false);
    expect(isBraced(player(1, 0, 0, { status: "out", braceTicks: 12 }))).toBe(false);
    expect(effectiveMass(enemy(100, "bulwark", 0, 0, { braceTicks: 12 }))).toBe(6);
  });
});

describe("knockback helpers", () => {
  it("caps magnitude and decays by 0.85, zeroing below 0.05", () => {
    expect(clampKnockback(3, 4)).toEqual({ x: 3, z: 4 });
    expect(clampKnockback(30, 40)).toEqual({ x: 12, z: 16 });
    expect(clampKnockback(Number.NaN, 1)).toEqual({ x: 0, z: 0 });

    let actor = enemy(100, "gloomling", 0, 0, { kbX: 10, kbZ: 0 });
    actor = decayKnockback(actor);
    expect(actor.kbX).toBeCloseTo(8.5, 10);
    actor = decayKnockback(actor);
    expect(actor.kbX).toBeCloseTo(7.225, 10);
    let tiny = enemy(101, "gloomling", 0, 0, { kbX: 0.05, kbZ: 0 });
    tiny = decayKnockback(tiny);
    expect(tiny.kbX).toBe(0);
    expect(tiny.kbZ).toBe(0);
    const capped = decayKnockback(enemy(102, "gloomling", 0, 0, { kbX: 30, kbZ: 0 }));
    expect(capped.kbX).toBe(20);
    // Braced speed threshold uses the same 0.2 constant from sim.
    expect(BRACE_STILL_SPEED).toBe(0.2);
  });
});

describe("resolveActorCollisions", () => {
  it("separates overlapping actors by mass-weighted push-out", () => {
    const unbraced = resolveActorCollisions(
      [player(1, 0, 0), enemy(100, "gloomling", 0.5, 0)],
      open,
    );
    expect(unbraced[0]?.x).toBeCloseTo(-0.2, 10);
    expect(unbraced[1]?.x).toBeCloseTo(0.9, 10);
    expect(unbraced[0]?.z).toBe(0);

    const braced = resolveActorCollisions(
      [player(1, 0, 0, { braceTicks: 4 }), enemy(100, "gloomling", 0.5, 0)],
      open,
    );
    expect(braced[0]?.x).toBeCloseTo(-0.12, 10);
    expect(braced[1]?.x).toBeCloseTo(0.98, 10);
  });

  it("is independent of input order (sorted by id)", () => {
    const actors = [
      enemy(100, "gloomling", 0.5, 0),
      player(1, 0, 0),
      enemy(50, "skitter", 0.2, 0.3),
    ];
    const a = resolveActorCollisions(actors, open);
    const b = resolveActorCollisions([...actors].reverse(), open);
    expect(a).toEqual(b);
    expect(a.map((x) => x.id)).toEqual([1, 50, 100]);
  });

  it("transfers knockback impulses only along the normal when approaching", () => {
    const result = resolveActorCollisions([player(1, 0, 0, { kbX: 10 }), player(2, 1, 0)], open);
    expect(result[0]?.x).toBeCloseTo(-0.05, 10);
    expect(result[1]?.x).toBeCloseTo(1.05, 10);
    expect(result[0]?.kbX).toBeCloseTo(4.25, 10);
    expect(result[1]?.kbX).toBeCloseTo(5.75, 10);

    const separating = resolveActorCollisions(
      [player(1, 0, 0, { kbX: -5 }), player(2, 1, 0, { kbX: 5 })],
      open,
    );
    expect(separating[0]?.kbX).toBe(-5);
    expect(separating[1]?.kbX).toBe(5);
  });

  it("keeps actors inside bounds and out of static circles after separation", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 3, halfD: 3 },
      circles: [{ x: 0, z: 0, r: 0.8 }],
    };
    const actors = [
      player(1, 2.15, 0),
      enemy(100, "skitter", 2.4, 0.1),
      enemy(101, "gloomling", 1.8, 0.1),
      enemy(102, "bulwark", -2, -2),
    ];
    const result = resolveActorCollisions(actors, geometry);
    for (const actor of result) {
      expect(Math.abs(actor.x)).toBeLessThanOrEqual(3 - actor.radius + 1e-6);
      expect(Math.abs(actor.z)).toBeLessThanOrEqual(3 - actor.radius + 1e-6);
      for (const circle of geometry.circles) {
        expect(Math.hypot(actor.x - circle.x, actor.z - circle.z)).toBeGreaterThanOrEqual(
          circle.r + actor.radius - 1e-4,
        );
      }
    }
    for (let i = 0; i < result.length; i += 1) {
      for (let j = i + 1; j < result.length; j += 1) {
        const a = result[i];
        const b = result[j];
        if (a === undefined || b === undefined || !a.solid || !b.solid) continue;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.02);
      }
    }
  });

  it("includes downed players as solid bodies but excludes out/dead actors", () => {
    const downed = resolveActorCollisions(
      [player(1, 0, 0, { status: "downed", hp: 0 }), enemy(100, "gloomling", 0.5, 0)],
      open,
    );
    expect(downed[0]?.x).toBeCloseTo(-0.2, 10);
    expect(downed[1]?.x).toBeCloseTo(0.9, 10);

    const ghost = [player(1, 0, 0, { status: "out", hp: 0 }), enemy(100, "gloomling", 0.5, 0)];
    const passed = resolveActorCollisions(ghost, open);
    expect(passed.find((a) => a.id === 1)?.x).toBe(0);
    expect(passed.find((a) => a.id === 100)?.x).toBe(0.5);

    const dead = [enemy(100, "gloomling", 0, 0, { status: "dead", hp: 0 }), player(1, 0.5, 0)];
    const through = resolveActorCollisions(dead, open);
    expect(through.find((a) => a.id === 1)?.x).toBe(0.5);
  });
});

describe("golden collision scenario", () => {
  it("matches the locked hash and positions", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 6, halfD: 5 },
      circles: [{ x: 2, z: 0, r: 0.8 }],
    };
    const result = resolveActorCollisions(
      [
        player(1, 3.4, 0.2, { braceTicks: 5, kbX: 6, kbZ: -1 }),
        player(2, 3.7, 0.1, { kbX: -2, kbZ: 0.5 }),
        enemy(100, "gloomling", 3.5, 0.4, { kbX: 0, kbZ: 3 }),
        enemy(101, "bulwark", -1, -1, { kbZ: 2 }),
      ],
      geometry,
    );
    expect(result).toMatchInlineSnapshot(`
      [
        {
          "baseMass": 2,
          "braceTicks": 5,
          "facingX": 0,
          "facingZ": -1,
          "faction": "player",
          "hp": 100,
          "id": 1,
          "invulnerableTicks": 0,
          "kbX": 2.711765607710213,
          "kbZ": -0.17013933632727188,
          "kind": "player",
          "launchHits": 0,
          "launchTicksRemaining": 0,
          "launchVictims": [],
          "launchedBy": null,
          "maxHp": 100,
          "radius": 0.55,
          "solid": true,
          "status": "up",
          "x": 3.313792233809398,
          "z": 0.31056394894145756,
        },
        {
          "baseMass": 2,
          "braceTicks": 0,
          "facingX": 0,
          "facingZ": -1,
          "faction": "player",
          "hp": 100,
          "id": 2,
          "invulnerableTicks": 0,
          "kbX": 3.865000000000001,
          "kbZ": -1.4549999999999985,
          "kind": "player",
          "launchHits": 0,
          "launchTicksRemaining": 0,
          "launchVictims": [],
          "launchedBy": null,
          "maxHp": 100,
          "radius": 0.55,
          "solid": true,
          "status": "up",
          "x": 4.2706789499564275,
          "z": -0.22253244599335512,
        },
        {
          "baseMass": 1,
          "braceTicks": 0,
          "facingX": 0,
          "facingZ": -1,
          "faction": "enemy",
          "hp": 30,
          "id": 100,
          "invulnerableTicks": 0,
          "kbX": 1.4229375691591457,
          "kbZ": 3.5905573453090844,
          "kind": "gloomling",
          "launchHits": 0,
          "launchTicksRemaining": 0,
          "launchVictims": [],
          "launchedBy": null,
          "maxHp": 30,
          "radius": 0.55,
          "solid": true,
          "status": "up",
          "x": 4.204229741049554,
          "z": 0.9524471365205677,
        },
        {
          "baseMass": 6,
          "braceTicks": 0,
          "facingX": 0,
          "facingZ": -1,
          "faction": "enemy",
          "hp": 150,
          "id": 101,
          "invulnerableTicks": 0,
          "kbX": 0,
          "kbZ": 2,
          "kind": "bulwark",
          "launchHits": 0,
          "launchTicksRemaining": 0,
          "launchVictims": [],
          "launchedBy": null,
          "maxHp": 150,
          "radius": 1,
          "solid": true,
          "status": "up",
          "x": -1,
          "z": -1,
        },
      ]
    `);
  });
});
