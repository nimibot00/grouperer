import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { PlayerSimInput, PlayerSimState, StaticGeometry } from "../src/index.js";
import {
  CRAWL_SPEED_MULT,
  createPlayerSimState,
  DASH_COOLDOWN_TICKS,
  DASH_IFRAME_TICKS,
  DASH_SPEED,
  DASH_TICKS,
  DT,
  PLAYER_MOVE_SPEED,
  PLAYER_RADIUS,
  resolveStatic,
  stepPlayer,
} from "../src/index.js";

const TOL = 1e-6;

interface RawCircle {
  fx: number;
  fz: number;
  r: number;
}

interface RawGeometry {
  halfW: number;
  halfD: number;
  circles: RawCircle[];
}

function buildGeometry(raw: RawGeometry): StaticGeometry {
  return {
    bounds: { halfW: raw.halfW, halfD: raw.halfD },
    circles: raw.circles.map((c) => ({
      x: c.fx * Math.max(0, raw.halfW - c.r - 1.5),
      z: c.fz * Math.max(0, raw.halfD - c.r - 1.5),
      r: c.r,
    })),
  };
}

function isValidGeometry(geometry: StaticGeometry): boolean {
  const { halfW, halfD } = geometry.bounds;
  const circles = geometry.circles;
  for (let i = 0; i < circles.length; i += 1) {
    const a = circles[i];
    if (a === undefined) return false;
    if (Math.abs(a.x) > halfW - a.r - 1.4 || Math.abs(a.z) > halfD - a.r - 1.4) return false;
    for (let j = i + 1; j < circles.length; j += 1) {
      const b = circles[j];
      if (b === undefined) return false;
      if (Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r + 1.5) return false;
    }
  }
  return true;
}

const rawGeometryArb: fc.Arbitrary<RawGeometry> = fc.record({
  halfW: fc.double({ min: 6, max: 16, noNaN: true }),
  halfD: fc.double({ min: 6, max: 16, noNaN: true }),
  circles: fc.array(
    fc.record({
      fx: fc.double({ min: -1, max: 1, noNaN: true }),
      fz: fc.double({ min: -1, max: 1, noNaN: true }),
      r: fc.double({ min: 0.4, max: 1.2, noNaN: true }),
    }),
    { maxLength: 4 },
  ),
});

const inputArb: fc.Arbitrary<PlayerSimInput> = fc.record({
  moveX: fc.double({ min: -1.2, max: 1.2, noNaN: true }),
  moveZ: fc.double({ min: -1.2, max: 1.2, noNaN: true }),
  aimX: fc.double({ min: -1.2, max: 1.2, noNaN: true }),
  aimZ: fc.double({ min: -1.2, max: 1.2, noNaN: true }),
  dash: fc.boolean(),
});

const caseArb = fc.record({
  geometry: rawGeometryArb,
  inputs: fc.array(inputArb, { minLength: 20, maxLength: 160 }),
  moveSpeedMult: fc.constantFrom(1, 1.2, 1.44, 0.75, CRAWL_SPEED_MULT),
  carryEmber: fc.boolean(),
});

function fnv1a(text: string): string {
  let hash = 2_166_136_261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

describe("sim properties", () => {
  it("keeps actors finite, in bounds, out of static circles, within speed and timer limits", () => {
    fc.assert(
      fc.property(caseArb, ({ geometry: raw, inputs, moveSpeedMult, carryEmber }) => {
        const geometry = buildGeometry(raw);
        fc.pre(isValidGeometry(geometry));

        const start = resolveStatic(0, 0, PLAYER_RADIUS, geometry);
        let state: PlayerSimState = createPlayerSimState({ x: start.x, z: start.z });
        let transcript = "";

        for (const input of inputs) {
          const before = state;
          const result = stepPlayer(state, input, geometry, { moveSpeedMult, carryEmber });
          const after = result.state;
          transcript += JSON.stringify(after);

          expect(Number.isFinite(after.x)).toBe(true);
          expect(Number.isFinite(after.z)).toBe(true);
          expect(Number.isFinite(after.facingX)).toBe(true);
          expect(Number.isFinite(after.facingZ)).toBe(true);
          expect(after.dashTicksRemaining).toBeGreaterThanOrEqual(0);
          expect(after.dashTicksRemaining).toBeLessThanOrEqual(DASH_TICKS);
          expect(after.dashIFrameTicksRemaining).toBeGreaterThanOrEqual(0);
          expect(after.dashIFrameTicksRemaining).toBeLessThanOrEqual(DASH_IFRAME_TICKS);
          expect(after.dashCooldownTicks).toBeGreaterThanOrEqual(0);
          expect(after.dashCooldownTicks).toBeLessThanOrEqual(DASH_COOLDOWN_TICKS);

          const { halfW, halfD } = geometry.bounds;
          expect(Math.abs(after.x)).toBeLessThanOrEqual(halfW - PLAYER_RADIUS + TOL);
          expect(Math.abs(after.z)).toBeLessThanOrEqual(halfD - PLAYER_RADIUS + TOL);
          for (const circle of geometry.circles) {
            expect(Math.hypot(after.x - circle.x, after.z - circle.z)).toBeGreaterThanOrEqual(
              circle.r + PLAYER_RADIUS - 1e-5,
            );
          }

          const maxWalk = PLAYER_MOVE_SPEED * moveSpeedMult * (carryEmber ? 0.85 : 1);
          const maxStep = Math.max(maxWalk, DASH_SPEED) * DT + TOL;
          expect(Math.hypot(result.intendedX, result.intendedZ)).toBeLessThanOrEqual(maxStep);
          // Static push-out may add displacement when an actor slides around a pillar/wall.
          if (!result.hitStatic) {
            expect(Math.hypot(result.movedX, result.movedZ)).toBeLessThanOrEqual(maxStep);
          }
          expect(result.speed).toBeGreaterThanOrEqual(0);

          if (result.startedDash) {
            expect(before.dashCooldownTicks).toBe(0);
            expect(before.dashTicksRemaining).toBe(0);
            expect(input.dash).toBe(true);
            expect(after.dashTicksRemaining).toBe(DASH_TICKS - 1);
            expect(after.dashIFrameTicksRemaining).toBe(DASH_IFRAME_TICKS - 1);
            expect(after.dashCooldownTicks).toBe(DASH_COOLDOWN_TICKS - 1);
          }
          state = after;
        }
        expect(transcript.length).toBeGreaterThan(0);
      }),
      { numRuns: 80 },
    );
  });

  it("is deterministic for identical input sequences", () => {
    fc.assert(
      fc.property(caseArb, ({ geometry: raw, inputs, moveSpeedMult, carryEmber }) => {
        const geometry = buildGeometry(raw);
        fc.pre(isValidGeometry(geometry));

        const play = (): string => {
          const start = resolveStatic(0, 0, PLAYER_RADIUS, geometry);
          let state = createPlayerSimState({ x: start.x, z: start.z });
          let transcript = "";
          for (const input of inputs) {
            const result = stepPlayer(state, input, geometry, { moveSpeedMult, carryEmber });
            state = result.state;
            transcript += JSON.stringify(state);
          }
          return transcript;
        };

        expect(play()).toBe(play());
      }),
      { numRuns: 40 },
    );
  });

  it("matches the locked 40-tick golden transcript", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 10, halfD: 8 },
      circles: [
        { x: 2, z: 0, r: 1 },
        { x: -3, z: 2, r: 0.8 },
      ],
    };
    let state = createPlayerSimState({ x: -2, z: 3 });
    let transcript = "";
    for (let i = 0; i < 40; i += 1) {
      const result = stepPlayer(
        state,
        {
          moveX: Math.sin(i * 0.7),
          moveZ: Math.cos(i * 0.4),
          aimX: Math.cos(i * 0.3),
          aimZ: Math.sin(i * 0.3),
          dash: i % 11 === 0,
        },
        geometry,
        { moveSpeedMult: i > 20 ? 1.2 : 1, carryEmber: i >= 15 && i < 25 },
      );
      state = result.state;
      transcript += JSON.stringify(state);
    }
    expect(fnv1a(transcript)).toBe("8f50fe5f");
    expect(state.x).toBeCloseTo(-1.3471486612849513, 10);
    expect(state.z).toBeCloseTo(4.788423814216003, 10);
    expect(state.facingX).toBeCloseTo(0.6475963386538759, 10);
    expect(state.facingZ).toBeCloseTo(-0.7619835839190333, 10);
    expect(state.dashCooldownTicks).toBe(4);
  });
});
