import { describe, expect, it } from "vitest";
import type { StaticGeometry } from "../src/index.js";
import { PLAYER_RADIUS, raycastStatic, resolveStatic } from "../src/index.js";

const open: StaticGeometry = { bounds: { halfW: 10, halfD: 8 }, circles: [] };

describe("resolveStatic", () => {
  it("clamps circles to rectangular bounds", () => {
    expect(resolveStatic(0, 0, PLAYER_RADIUS, open)).toEqual({ x: 0, z: 0, hit: false });
    expect(resolveStatic(20, -20, PLAYER_RADIUS, open)).toEqual({
      x: 10 - PLAYER_RADIUS,
      z: -(8 - PLAYER_RADIUS),
      hit: true,
    });
  });

  it("pushes circles out of static circles including overlapping obstacles", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 10, halfD: 10 },
      circles: [
        { x: 3, z: 0, r: 1 },
        { x: 6.5, z: 0, r: 1 },
      ],
    };
    const centerHit = resolveStatic(3, 0, PLAYER_RADIUS, geometry);
    expect(centerHit.hit).toBe(true);
    expect(Math.hypot(centerHit.x - 3, centerHit.z - 0)).toBeGreaterThanOrEqual(1.55 - 1e-9);

    const pushed = resolveStatic(4.1, 0, PLAYER_RADIUS, geometry);
    expect(pushed.hit).toBe(true);
    for (const circle of geometry.circles) {
      expect(Math.hypot(pushed.x - circle.x, pushed.z - circle.z)).toBeGreaterThanOrEqual(
        circle.r + PLAYER_RADIUS - 1e-6,
      );
    }
  });

  it("returns finite positions when starting outside bounds", () => {
    const result = resolveStatic(-100, 100, PLAYER_RADIUS, open);
    expect(result.x).toBe(-(10 - PLAYER_RADIUS));
    expect(result.z).toBe(8 - PLAYER_RADIUS);
  });
});

describe("raycastStatic", () => {
  it("hits bounds at the room edge", () => {
    expect(raycastStatic(0, 0, 1, 0, 50, open)).toEqual({
      distance: 10,
      kind: "bounds",
      circleIndex: null,
    });
    expect(raycastStatic(0, 0, 0, -1, 50, open)).toEqual({
      distance: 8,
      kind: "bounds",
      circleIndex: null,
    });
  });

  it("returns the nearest circle hit before bounds", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 10, halfD: 8 },
      circles: [
        { x: 4, z: 0, r: 1 },
        { x: 6, z: 0, r: 1 },
      ],
    };
    expect(raycastStatic(0, 0, 1, 0, 20, geometry)).toEqual({
      distance: 3,
      kind: "circle",
      circleIndex: 0,
    });
    expect(raycastStatic(0, 0, 0, 1, 20, geometry).kind).toBe("bounds");
  });

  it("respects maxDist and degenerate rays", () => {
    expect(raycastStatic(0, 0, 1, 0, 2, open)).toEqual({
      distance: 2,
      kind: null,
      circleIndex: null,
    });
    expect(raycastStatic(0, 0, 0, 0, 5, open)).toEqual({
      distance: 5,
      kind: null,
      circleIndex: null,
    });
    expect(raycastStatic(0, 0, 1, 0, 0, open).distance).toBe(0);
  });
});
