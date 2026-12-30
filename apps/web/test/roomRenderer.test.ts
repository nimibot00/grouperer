import { describe, expect, it } from "vitest";
import { CAMERA_FOV_DEG, computeCameraRig } from "../src/game/camera.js";
import {
  ARCHETYPE_FLOOR_COLOR,
  ENEMY_KIND_COLOR,
  PROJECTILE_COLOR,
  STATIC_PROP_COLOR,
} from "../src/game/palette.js";

describe("room renderer framing and palette", () => {
  it("computes a deterministic fixed camera rig framed to bounds and aspect", () => {
    const landscape = computeCameraRig(16, 12, 16 / 9);
    const portrait = computeCameraRig(16, 12, 9 / 16);
    const larger = computeCameraRig(24, 18, 16 / 9);
    expect(landscape.fov).toBe(CAMERA_FOV_DEG);
    expect(landscape.target).toEqual([0, 0, 0]);
    expect(landscape.position[0]).toBe(0);
    expect(landscape.position[1]).toBeGreaterThan(0);
    expect(landscape.position[2]).toBeGreaterThan(0);
    expect(portrait.position[1]).toBeGreaterThan(landscape.position[1]);
    expect(larger.position[1]).toBeGreaterThan(landscape.position[1]);
    expect(landscape.far).toBeGreaterThan(landscape.position[1]);
    expect(computeCameraRig(16, 12, 0)).toEqual(computeCameraRig(16, 12, 16 / 9));
    expect(computeCameraRig(Number.NaN, -5, Number.NaN)).toEqual(computeCameraRig(1, 1, 16 / 9));
  });

  it("defines palette colors for all room archetypes, props, enemies and orbs", () => {
    expect(Object.keys(ARCHETYPE_FLOOR_COLOR).sort()).toEqual([
      "grove",
      "open",
      "ring",
      "twin_lanes",
    ]);
    expect(STATIC_PROP_COLOR).toMatchObject({
      pillar: expect.any(String),
      hearth: expect.any(String),
      obelisk: expect.any(String),
      brazier: expect.any(String),
    });
    expect(ENEMY_KIND_COLOR[1]).toBeTruthy();
    expect(ENEMY_KIND_COLOR[7]).toBeTruthy();
    expect(PROJECTILE_COLOR[1]).toBeTruthy();
    expect(PROJECTILE_COLOR[3]).toBeTruthy();
  });
});
