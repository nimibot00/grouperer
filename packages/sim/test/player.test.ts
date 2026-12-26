import { describe, expect, it } from "vitest";
import type { PlayerSimInput, PlayerSimState, StaticGeometry } from "../src/index.js";
import {
  CRAWL_SPEED_MULT,
  createPlayerSimState,
  DASH_COOLDOWN_TICKS,
  DASH_IFRAME_TICKS,
  DASH_TICKS,
  DT,
  isDashInvulnerable,
  isDashing,
  PLAYER_MOVE_SPEED,
  stepPlayer,
  updateBrace,
} from "../src/index.js";

const open: StaticGeometry = { bounds: { halfW: 20, halfD: 20 }, circles: [] };
const neutral: PlayerSimInput = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, dash: false };

const run = (
  start: PlayerSimState,
  inputs: readonly PlayerSimInput[],
  geometry: StaticGeometry = open,
  modifiers = {},
): { state: PlayerSimState; results: ReturnType<typeof stepPlayer>[] } => {
  let state = start;
  const results: ReturnType<typeof stepPlayer>[] = [];
  for (const input of inputs) {
    const result = stepPlayer(state, input, geometry, modifiers);
    state = result.state;
    results.push(result);
  }
  return { state, results };
};

describe("stepPlayer movement", () => {
  it("has safe defaults", () => {
    const state = createPlayerSimState();
    expect(state).toMatchObject({
      x: 0,
      z: 0,
      facingX: 0,
      facingZ: -1,
      dashTicksRemaining: 0,
      dashIFrameTicksRemaining: 0,
      dashCooldownTicks: 0,
    });
  });

  it("moves at 5.2 u/s and keeps facing when aim is zero", () => {
    const state = createPlayerSimState({ x: -2, z: 0 });
    const { state: end, results } = run(
      state,
      Array.from({ length: 10 }, () => ({ ...neutral, moveX: 1 })),
    );
    expect(end.x).toBeCloseTo(-2 + PLAYER_MOVE_SPEED * DT * 10, 10);
    expect(end.z).toBe(0);
    expect(end.facingX).toBe(0);
    expect(end.facingZ).toBe(-1);
    expect(results[0]?.speed).toBeCloseTo(PLAYER_MOVE_SPEED, 10);
  });

  it("normalizes diagonal movement and clamps per axis before normalizing", () => {
    const diagonal = run(createPlayerSimState(), [{ ...neutral, moveX: 1, moveZ: 1 }]);
    const clamped = run(createPlayerSimState(), [{ ...neutral, moveX: 5, moveZ: -7 }]);
    const step = (PLAYER_MOVE_SPEED * DT) / Math.SQRT2;
    expect(diagonal.state.x).toBeCloseTo(step, 10);
    expect(diagonal.state.z).toBeCloseTo(step, 10);
    expect(Math.hypot(diagonal.state.x, diagonal.state.z)).toBeCloseTo(PLAYER_MOVE_SPEED * DT, 10);
    // (5,-7) clamps to (1,-1) then normalizes to (+√½,-√½).
    expect(clamped.state.x).toBeCloseTo(step, 10);
    expect(clamped.state.z).toBeCloseTo(-step, 10);
  });

  it("updates facing from nonzero aim only, normalized", () => {
    const aimed = stepPlayer(createPlayerSimState(), { ...neutral, aimX: 3, aimZ: -3 }, open);
    expect(aimed.state.facingX).toBeCloseTo(Math.SQRT1_2, 10);
    expect(aimed.state.facingZ).toBeCloseTo(-Math.SQRT1_2, 10);

    const kept = stepPlayer(aimed.state, neutral, open);
    expect(kept.state.facingX).toBeCloseTo(Math.SQRT1_2, 10);
    expect(kept.state.facingZ).toBeCloseTo(-Math.SQRT1_2, 10);
  });

  it("applies walk-speed modifiers and carry/crawl multipliers, not to dash", () => {
    const bigBoots = run(createPlayerSimState(), [{ ...neutral, moveX: 1 }], open, {
      moveSpeedMult: 1.2,
    });
    expect(bigBoots.state.x).toBeCloseTo(PLAYER_MOVE_SPEED * 1.2 * DT, 10);

    const carrying = run(createPlayerSimState(), [{ ...neutral, moveX: 1 }], open, {
      moveSpeedMult: 1.2,
      carryEmber: true,
    });
    expect(carrying.state.x).toBeCloseTo(PLAYER_MOVE_SPEED * 1.2 * 0.85 * DT, 10);

    const crawling = run(createPlayerSimState({ facingX: 1, facingZ: 0 }), [{ ...neutral }], open, {
      moveSpeedMult: CRAWL_SPEED_MULT,
    });
    expect(crawling.state.x).toBe(0);
    const crawlingMove = run(
      createPlayerSimState({ facingX: 1, facingZ: 0 }),
      [{ ...neutral, moveX: 1 }],
      open,
      { moveSpeedMult: CRAWL_SPEED_MULT },
    );
    expect(crawlingMove.state.x).toBeCloseTo(1.2 * DT, 10);

    const dashWithMods = stepPlayer(
      createPlayerSimState({ facingX: 1, facingZ: 0 }),
      { ...neutral, dash: true },
      open,
      { moveSpeedMult: 1.2, carryEmber: true },
    );
    expect(dashWithMods.state.x).toBeCloseTo(14.4 * DT, 10);
  });

  it("clamps to bounds and slides along them", () => {
    const geometry: StaticGeometry = { bounds: { halfW: 3, halfD: 3 }, circles: [] };
    const wallHit = stepPlayer(
      createPlayerSimState({ x: 2.4, z: 0 }),
      { ...neutral, moveX: 1 },
      geometry,
    );
    expect(wallHit.state.x).toBeCloseTo(3 - 0.55, 10);
    expect(wallHit.hitStatic).toBe(true);
    expect(wallHit.movedX).toBeCloseTo(0.05, 10);

    const slide = stepPlayer(
      createPlayerSimState({ x: 2.4, z: 0 }),
      { ...neutral, moveX: 1, moveZ: 1 },
      geometry,
    );
    expect(slide.state.x).toBeCloseTo(2.45, 10);
    expect(slide.state.z).toBeCloseTo(Math.SQRT1_2 * 5.2 * DT, 10);
    expect(slide.hitStatic).toBe(true);
  });

  it("slides around static circles", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 1, z: 0, r: 0.5 }],
    };
    const { state, results } = run(
      createPlayerSimState({ x: -1, z: 0 }),
      Array.from({ length: 20 }, () => ({ ...neutral, moveX: 1 })),
      geometry,
    );
    expect(state.x).toBeLessThanOrEqual(1 - (0.5 + 0.55) + 1e-9);
    expect(state.x).toBeGreaterThanOrEqual(1 - (0.5 + 0.55) - 1e-6);
    for (const circle of geometry.circles) {
      expect(Math.hypot(state.x - circle.x, state.z - circle.z)).toBeGreaterThanOrEqual(
        circle.r + 0.55 - 1e-6,
      );
    }
    expect(results.some((r) => r.hitStatic)).toBe(true);
  });

  it("handles non-finite input defensively as zero", () => {
    const result = stepPlayer(
      createPlayerSimState(),
      {
        moveX: Number.NaN,
        moveZ: Number.POSITIVE_INFINITY,
        aimX: Number.NaN,
        aimZ: -1,
        dash: false,
      },
      open,
    );
    expect(result.state.x).toBe(0);
    expect(result.state.z).toBe(0);
    expect(result.state.facingZ).toBe(-1);
  });
});

describe("stepPlayer dash", () => {
  it("is tick-exact: 4 movement ticks at 14.4 u/s, 5 i-frames, cooldown 44", () => {
    const inputDash: PlayerSimInput = { ...neutral, dash: true };
    const start = createPlayerSimState({ x: 0, z: 0, facingX: 0, facingZ: -1 });
    const { state, results } = run(start, [inputDash, neutral, neutral, neutral, neutral]);

    expect(results[0]?.startedDash).toBe(true);
    expect(results.slice(1).every((r) => !r.startedDash)).toBe(true);
    for (let i = 0; i < DASH_TICKS; i += 1) {
      expect(results[i]?.movedZ).toBeCloseTo(-14.4 * DT, 10);
      expect(results[i]?.state.dashTicksRemaining).toBe(DASH_TICKS - 1 - i);
    }
    expect(results[3]?.movedZ).toBeCloseTo(-14.4 * DT, 10);
    expect(results[4]?.movedZ).toBe(0);
    expect(state.z).toBeCloseTo(-2.88, 10);
    expect(state.dashTicksRemaining).toBe(0);

    // 5 invulnerable ticks, including tick 4 after dash movement ended.
    expect(results.map((r) => r.state.dashIFrameTicksRemaining)).toEqual([
      DASH_IFRAME_TICKS - 1,
      DASH_IFRAME_TICKS - 2,
      DASH_IFRAME_TICKS - 3,
      DASH_IFRAME_TICKS - 4,
      0,
    ]);
    const stateAt = (index: number): PlayerSimState => {
      const result = results[index];
      if (result === undefined) throw new Error(`missing step result ${index}`);
      return result.state;
    };
    expect(isDashing(stateAt(0))).toBe(true);
    expect(isDashing(stateAt(3))).toBe(false);
    expect(isDashInvulnerable(stateAt(3))).toBe(true);
    expect(isDashInvulnerable(stateAt(4))).toBe(false);
    expect(results[0]?.state.dashCooldownTicks).toBe(DASH_COOLDOWN_TICKS - 1);
  });

  it("becomes ready exactly 44 ticks after a dash starts", () => {
    let state = createPlayerSimState({ facingX: 1, facingZ: 0 });
    const starts: number[] = [];
    for (let tick = 0; tick < 50; tick += 1) {
      // Keep dash pressed on every tick; the sim only starts when cooldown is 0.
      const result = stepPlayer(state, { ...neutral, dash: true, aimX: 1 }, open);
      state = result.state;
      if (result.startedDash) starts.push(tick);
    }
    expect(starts.slice(0, 2)).toEqual([0, DASH_COOLDOWN_TICKS]);
  });

  it("dashes along movement when magnitude >= 0.2, otherwise facing", () => {
    const moving = stepPlayer(
      createPlayerSimState({ facingX: 0, facingZ: -1 }),
      { ...neutral, moveX: 0, moveZ: -1, dash: true },
      open,
    );
    expect(moving.state.dashDirZ).toBe(-1);
    expect(moving.state.x).toBe(0);
    expect(moving.state.z).toBeCloseTo(-0.72, 10);

    const tinyMove = stepPlayer(
      createPlayerSimState({ facingX: 1, facingZ: 0 }),
      { ...neutral, moveX: 0.1, moveZ: 0, dash: true },
      open,
    );
    expect(tinyMove.state.dashDirX).toBe(1);
    expect(tinyMove.state.x).toBeCloseTo(0.72, 10);
    expect(tinyMove.state.z).toBe(0);
  });

  it("dash input during cooldown or existing dash does not restart", () => {
    let state = createPlayerSimState({ facingX: 1, facingZ: 0 });
    const first = stepPlayer(state, { ...neutral, dash: true }, open);
    state = first.state;
    const during = stepPlayer(state, { ...neutral, dash: true }, open);
    expect(during.startedDash).toBe(false);
    expect(during.state.dashTicksRemaining).toBe(DASH_TICKS - 2);
    state = during.state;
    // Advance until cooldown has 1 tick left.
    while (state.dashCooldownTicks > 1) {
      state = stepPlayer(state, { ...neutral, dash: true }, open).state;
      expect(state.dashCooldownTicks >= 0).toBe(true);
    }
    const blocked = stepPlayer(state, { ...neutral, dash: true }, open);
    expect(blocked.startedDash).toBe(false);
    expect(blocked.state.dashCooldownTicks).toBe(0);
    const ready = stepPlayer(blocked.state, { ...neutral, dash: true }, open);
    expect(ready.startedDash).toBe(true);
  });

  it("stops at walls while dashing and reports hitStatic", () => {
    const geometry: StaticGeometry = { bounds: { halfW: 1.2, halfD: 5 }, circles: [] };
    const result = stepPlayer(
      createPlayerSimState({ x: 0, facingX: 1, facingZ: 0 }),
      { ...neutral, dash: true },
      geometry,
    );
    expect(result.state.x).toBeCloseTo(1.2 - 0.55, 10);
    expect(result.hitStatic).toBe(true);
    expect(result.movedX).toBeCloseTo(0.65, 10);
    expect(result.state.dashTicksRemaining).toBe(DASH_TICKS - 1);
  });
});

describe("updateBrace", () => {
  const still = { moveMagnitude: 0, speed: 0, dashing: false, canBrace: true };

  it("braces after 4 consecutive qualifying ticks", () => {
    let ticks = 0;
    for (let i = 1; i <= 4; i += 1) {
      const state = updateBrace(ticks, still);
      ticks = state.ticks;
      expect(state.ticks).toBe(i);
      expect(state.braced).toBe(i === 4);
    }
    expect(updateBrace(ticks, still)).toEqual({ ticks: 5, braced: true });
  });

  it("resets on movement input above 0.05, speed >= 0.2, dashing or when unable to brace", () => {
    expect(updateBrace(4, { ...still, moveMagnitude: 0.06 })).toEqual({ ticks: 0, braced: false });
    expect(updateBrace(4, { ...still, speed: 0.2 })).toEqual({ ticks: 0, braced: false });
    expect(updateBrace(4, { ...still, dashing: true })).toEqual({ ticks: 0, braced: false });
    expect(updateBrace(4, { ...still, canBrace: false })).toEqual({ ticks: 0, braced: false });
    expect(updateBrace(3, { ...still, moveMagnitude: 0.04, speed: 0.19 })).toEqual({
      ticks: 4,
      braced: true,
    });
  });
});
