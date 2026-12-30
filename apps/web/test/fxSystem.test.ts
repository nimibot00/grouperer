import type { GameEvents } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import { FX_POOL_CAPACITY, FxSystem, RING_COLOR_HINT } from "../src/game/fxSystem.js";

function batch(t: number, ...ev: GameEvents["ev"]): GameEvents {
  return { e: 1, t, ev };
}

describe("combat FX system", () => {
  it("spawns pooled beams, telegraphs, particles, popups and shake from events", () => {
    const fx = new FxSystem();
    fx.handleEvents(
      batch(
        10,
        ["beam", 1, 0, 0, 0, 5, 0, [[100, 4, 0]], [], 0],
        ["hit", 1, 100, 14, 0, 4, 0],
        ["slam_telegraph", 101, 2, 3, 2.5, 20],
        ["charge_telegraph", 0, 0, 4, 0, 1],
        ["boss_shockwave_telegraph", 107, 0, 0, 1, 6, 30],
        ["bonk", 1, 2, 1, 1],
        ["shove", 1, 101, 10, 12, 1, 4, 0],
        ["pinball_hit", 1, 101, 102, 8, 3, 3],
        ["dash", 1, 0, 0],
      ),
      1000,
    );
    expect(fx.beams.filter((beam) => beam.active)).toHaveLength(1);
    expect(
      fx.rings
        .filter((ring) => ring.active)
        .map((ring) => ring.kind)
        .sort(),
    ).toEqual(["shockwave", "slam"]);
    expect(fx.lines.filter((line) => line.active)).toHaveLength(1);
    expect(fx.dashTrails.filter((trail) => trail.active)).toHaveLength(1);
    expect(fx.popups.filter((popup) => popup.active).map((popup) => popup.text)).toEqual(
      expect.arrayContaining(["BONK!", "LAUNCH!", "PINBALL!", "-10", "-8", "-14"]),
    );
    expect(fx.activeParticleCount()).toBeGreaterThan(10);
    expect(fx.shake).toBeGreaterThan(0.1);

    fx.update(1100);
    expect(fx.shake).toBeLessThan(0.5);
    fx.update(2500);
    expect(fx.beams.every((beam) => !beam.active)).toBe(true);
    expect(fx.rings.every((ring) => !ring.active)).toBe(true);
    expect(fx.lines.every((line) => !line.active)).toBe(true);
    expect(fx.popups.every((popup) => !popup.active)).toBe(true);
    expect(fx.activeParticleCount()).toBe(0);
    fx.update(3000);
    expect(fx.shake).toBe(0);
  });

  it("suppresses shake and heavy particles under reduced motion", () => {
    const fx = new FxSystem({ reducedMotion: true });
    fx.handleEvents(
      batch(
        5,
        ["slam_impact", 101, 0, 0, 3, [], 0],
        ["boss_stomp_impact", 107, 0, 0, 4, []],
        ["beam", 1, 0, 0, 0, 6, 0, [], [], 0],
        ["hit", 1, 100, 20, 0, 2, 0],
      ),
      500,
    );
    expect(fx.shake).toBe(0);
    expect(fx.rings.filter((ring) => ring.active).length).toBeGreaterThan(0);
    expect(fx.beams.filter((beam) => beam.active)).toHaveLength(1);
    expect(fx.activeParticleCount()).toBeLessThanOrEqual(6);
    fx.addShake(1);
    expect(fx.shake).toBe(0);
  });

  it("hides damage numbers when disabled but keeps combat callouts", () => {
    const fx = new FxSystem({ showDamageNumbers: false });
    fx.handleEvents(
      batch(
        1,
        ["hit", 1, 100, 14, 0, 2, 2],
        ["bonk", 1, 2, 1, 1],
        ["shove", 1, 100, 10, 9, 0, 2, 2],
      ),
      100,
    );
    const texts = fx.popups.filter((popup) => popup.active).map((popup) => popup.text);
    expect(texts).toContain("BONK!");
    expect(texts).toContain("SHOVE!");
    expect(texts).not.toContain("-14");
    expect(texts).not.toContain("-10");
  });

  it("respects pool capacities under event floods", () => {
    const fx = new FxSystem();
    for (let index = 0; index < 200; index += 1) {
      fx.handleTuple(["beam", 1, 0, 0, 0, 5, 0, [], [], 0], 1, 100 + index);
      fx.handleTuple(["bonk", 1, 2, 0, 0], 1, 100 + index);
    }
    expect(fx.particles.length).toBe(FX_POOL_CAPACITY.particles);
    expect(fx.particles.filter((particle) => particle.active).length).toBeLessThanOrEqual(
      FX_POOL_CAPACITY.particles,
    );
    expect(fx.beams.filter((beam) => beam.active).length).toBe(FX_POOL_CAPACITY.beams);
    expect(fx.popups.filter((popup) => popup.active).length).toBe(FX_POOL_CAPACITY.popups);
    expect(RING_COLOR_HINT.slam).toBe("#ff8a5b");
  });

  it("handles malformed event tuples without throwing", () => {
    const fx = new FxSystem();
    expect(() => {
      fx.handleTuple(["beam", null, undefined, "x"], 0, 0);
      fx.handleTuple(["hit"], 0, 0);
      fx.handleTuple(["hearth_damage", "bad"], 0, 0);
    }).not.toThrow();
    expect(fx.beams.some((beam) => beam.active)).toBe(true);
  });
});
