import type { GameFrame, PlayerTuple, RoomSnapshot } from "@grouperer/protocol";
import { PLAYER_FLAG_BITS } from "@grouperer/protocol";
import { createPlayerSimState, type StaticGeometry, stepPlayer } from "@grouperer/sim";
import { describe, expect, it, vi } from "vitest";
import { aimStickVector, groundPointFromRay, moveStickVector, pointerAim } from "../src/net/aim.js";
import { COSMETIC_SHOT_TTL_MS, CosmeticShotPool } from "../src/net/cosmetics.js";
import { InputSampler, type RawInputSample } from "../src/net/inputSampler.js";
import {
  createSampledState,
  FRAME_RING_TICKS,
  FrameBuffer,
  INTERPOLATION_DELAY_TICKS,
} from "../src/net/interpolation.js";
import {
  createPredictionState,
  decayRenderOffset,
  geometryFromRoomScene,
  movementModifiers,
  RECONCILE_SNAP_DISTANCE,
  reconcileFrame,
  simInputFromInputFrame,
} from "../src/net/prediction.js";
import { createNetStore } from "../src/net/store.js";

const GEOMETRY: StaticGeometry = { bounds: { halfW: 50, halfD: 50 }, circles: [] };

function playerTuple(
  x: number,
  z = 0,
  overrides: Partial<Record<number, number>> = {},
): PlayerTuple {
  const base: PlayerTuple = [1, x, z, 1, 0, 100, 100, 0, 0, 0, 0, 0];
  return base.map((value, index) => overrides[index] ?? value) as PlayerTuple;
}

function frameAt(t: number, x: number, extra: Partial<GameFrame> = {}): GameFrame {
  return {
    e: 1,
    t,
    a: -1,
    s: "active",
    o: { k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 },
    p: [playerTuple(x)],
    n: [],
    b: [],
    ...extra,
  };
}

function makeSnapshot(boons: readonly { id: string; tier: number }[] = []): RoomSnapshot {
  return {
    v: 1,
    serverNow: 0,
    phase: "room",
    room: { code: "AB2DEF", hostId: "p1", maxPlayers: 4 },
    you: { playerId: "p1" },
    players: [
      {
        id: "p1",
        name: "Ada",
        color: "teal",
        symbol: "circle",
        isHost: true,
        connected: true,
        hp: 100,
        maxHp: 100,
        status: "up",
      },
    ],
    run: {
      seed: "R9W4TC",
      currentNodeId: "n1",
      clearedNodeIds: [],
      boons: boons.map((boon) => ({ id: boon.id, tier: boon.tier })),
      roomsCleared: 0,
      elapsedMs: 0,
    },
    roomMeta: {
      nodeId: "n1",
      type: "attack",
      title: "Test",
      roomPhase: "active",
      objectiveText: "Clear the room.",
      playerCount: 1,
    },
    roomScene: {
      archetype: "open",
      halfW: 50,
      halfD: 50,
      staticCircles: [],
      portals: [{ x: 0, z: 0 }],
      playerSpawns: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 2, z: 0 },
        { x: 3, z: 0 },
      ],
      objectiveKind: "attack",
    },
  };
}

describe("frame interpolation buffer", () => {
  it("interpolates between bracketing frames at latest-2 ticks", () => {
    const buffer = new FrameBuffer();
    expect(buffer.push(frameAt(0, 0), 0)).toBe(true);
    expect(buffer.push(frameAt(1, 1), 50)).toBe(true);
    expect(buffer.push(frameAt(2, 2), 100)).toBe(true);
    expect(buffer.push(frameAt(3, 3), 150)).toBe(true);
    expect(INTERPOLATION_DELAY_TICKS).toBe(2);
    expect(buffer.renderTick()).toBe(1);
    const out = createSampledState();
    expect(buffer.sample(160, out)).toBe(true);
    expect(out.valid).toBe(true);
    expect(out.playerCount).toBe(1);
    expect(out.players[0]?.x).toBeCloseTo(1);
    expect(out.tick).toBe(1);
    expect(out.held).toBe(false);

    expect(buffer.sample(160, out, 2.5)).toBe(true);
    expect(out.players[0]?.x).toBeCloseTo(2.5);
    expect(out.alpha).toBeCloseTo(0.5);
  });

  it("holds the latest pose when starved or when no lower frame exists", () => {
    const buffer = new FrameBuffer();
    buffer.push(frameAt(5, 5), 1000);
    buffer.push(frameAt(6, 6), 1050);
    const out = createSampledState();
    expect(buffer.sample(1100, out, 0)).toBe(true);
    expect(out.held).toBe(true);
    expect(out.players[0]?.x).toBeCloseTo(6);
    expect(buffer.sample(1050 + 200, out, 5.5)).toBe(true);
    expect(out.held).toBe(true);
    expect(out.players[0]?.x).toBeCloseTo(6);
  });

  it("interpolates enemy and projectile positions while using discrete lower-frame state", () => {
    const buffer = new FrameBuffer();
    const first = frameAt(0, 0, {
      n: [[100, 1, 0, 0, 1, 0, 10, 10, 0, 7, 0]],
      b: [[5, 1, 0, 0, 2, 0, 30]],
      o: { k: "attack", wave: 1, wavesTotal: 1, alive: 1, pending: 0 },
    });
    const second = frameAt(1, 0.26, {
      n: [[100, 1, 2, 4, 0, 1, 6, 10, 1, 0, 0]],
      b: [[5, 1, 2, 2, 0, 2, 25]],
      o: { k: "attack", wave: 2, wavesTotal: 2, alive: 1, pending: 0 },
    });
    buffer.push(first, 0);
    buffer.push(second, 50);
    const out = createSampledState();
    expect(buffer.sample(60, out, 0.5)).toBe(true);
    expect(out.enemyCount).toBe(1);
    expect(out.enemies[0]).toMatchObject({ id: 100, kind: 1, hp: 10, fsm: 0, windup: 7 });
    expect(out.enemies[0]?.x).toBeCloseTo(1);
    expect(out.enemies[0]?.z).toBeCloseTo(2);
    expect(out.projectileCount).toBe(1);
    expect(out.projectiles[0]).toMatchObject({ id: 5, kind: 1, ttl: 30 });
    expect(out.projectiles[0]?.x).toBeCloseTo(1);
    expect(out.projectiles[0]?.z).toBeCloseTo(1);
    expect(out.objective).toMatchObject({ wave: 1 });
  });

  it("keeps 16 frames, ignores stale epochs and resets on a new epoch", () => {
    const buffer = new FrameBuffer();
    for (let tick = 0; tick < 20; tick += 1) buffer.push(frameAt(tick, tick), tick * 50);
    expect(FRAME_RING_TICKS).toBe(16);
    expect(buffer.size()).toBe(16);
    expect(buffer.latestTick()).toBe(19);
    expect(buffer.push(frameAt(3, 100, { e: 0 }), 0)).toBe(false);
    expect(buffer.push(frameAt(0, 0, { e: 2 }), 500)).toBe(true);
    expect(buffer.getEpoch()).toBe(2);
    expect(buffer.size()).toBe(1);
    expect(buffer.latest()?.t).toBe(0);
  });
});

describe("aim projection and sticks", () => {
  it("intersects camera rays with the ground plane and clamps aim", () => {
    expect(
      groundPointFromRay({
        origin: { x: 0, y: 10, z: 5 },
        direction: { x: 0, y: -1, z: -0.5 },
      }),
    ).toEqual({ x: 0, z: 0 });
    expect(
      groundPointFromRay({ origin: { x: 0, y: 1, z: 0 }, direction: { x: 1, y: 0, z: 0 } }),
    ).toBeNull();

    const aim = pointerAim({
      point: { x: 100, z: 100 },
      playerX: 0,
      playerZ: 0,
      facingX: 0,
      facingZ: -1,
      halfW: 10,
      halfD: 8,
    });
    expect(aim.pointX).toBeCloseTo(11);
    expect(aim.pointZ).toBeCloseTo(9);
    expect(aim.aimX).toBeGreaterThan(0);
    expect(aim.aimY).toBeGreaterThan(0);

    const close = pointerAim({
      point: { x: 0.1, z: 0 },
      playerX: 0,
      playerZ: 0,
      facingX: 0,
      facingZ: -1,
      halfW: 10,
      halfD: 8,
    });
    expect(close.usesFacing).toBe(true);
    expect(close.aimX).toBe(0);
    expect(close.aimY).toBe(-1);
  });

  it("applies stick dead zones and normalizes aim", () => {
    expect(moveStickVector(2, 0, 56, 0.15).active).toBe(false);
    expect(moveStickVector(28, 0, 56, 0.15)).toMatchObject({ x: 0.5, y: 0, active: true });
    expect(moveStickVector(200, 0, 56, 0.15)).toMatchObject({ x: 1, y: 0, active: true });
    const aim = aimStickVector(30, 40, 50, 0.15);
    expect(aim.active).toBe(true);
    expect(aim.x).toBeCloseTo(0.6);
    expect(aim.y).toBeCloseTo(0.8);
    expect(aimStickVector(3, 0, 56, 0.15).active).toBe(false);
  });
});

describe("prediction and reconciliation", () => {
  it("derives movement modifiers and prediction state from frames", () => {
    const snapshot = makeSnapshot([
      { id: "big_boots", tier: 2 },
      { id: "sharp_wick", tier: 1 },
    ]);
    expect(movementModifiers(snapshot, false)).toEqual({
      moveSpeedMult: 1.2,
      carryEmber: false,
    });
    const state = createPredictionState(
      playerTuple(1, 2, { 8: PLAYER_FLAG_BITS.carryingEmber, 3: 0, 4: 0 }),
      null,
    );
    expect(state.facingX).toBe(0);
    expect(state.facingZ).toBe(-1);
    expect(state.x).toBe(1);
    expect(state.z).toBe(2);
    expect(
      createPredictionState(playerTuple(0, 0, { 8: PLAYER_FLAG_BITS.dashing }), null)
        .dashTicksRemaining,
    ).toBe(1);
  });

  it("drops acked inputs, replays pending inputs and smooths correction", () => {
    const snapshot = makeSnapshot();
    const geometry = geometryFromRoomScene(snapshot.roomScene);
    const baseInput = {
      moveX: 1,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      fire: false,
      dash: false,
      interact: false,
      viewTick: 0,
    };
    const pendingInput = { seq: 2, input: { ...baseInput, seq: 2 } };
    const pending = [{ seq: 1, input: { ...baseInput, seq: 1 } }, pendingInput];
    const previous = createPlayerSimState({ x: 0.52, z: 0, facingX: 1, facingZ: 0 });
    const result = reconcileFrame({
      frame: frameAt(2, 0.1, { a: 1 }),
      localActorId: 1,
      snapshot,
      geometry,
      previousPrediction: previous,
      pending,
      previousRenderOffset: { x: 0, z: 0 },
    });
    expect(result).not.toBeNull();
    const expected = stepPlayer(
      createPlayerSimState({ x: 0.1, z: 0, facingX: 1, facingZ: 0 }),
      simInputFromInputFrame(pendingInput.input),
      geometry,
      {},
    ).state;
    expect(result?.state.x).toBeCloseTo(expected.x);
    expect(result?.pending).toHaveLength(1);
    expect(result?.pending[0]?.seq).toBe(2);
    expect(result?.snapped).toBe(false);
    expect(result?.renderOffset.x).toBeCloseTo(expected.x - 0.52);
    expect(result?.correctionMagnitude).toBeGreaterThan(0);

    const snapped = reconcileFrame({
      frame: frameAt(2, 5, { a: 2 }),
      localActorId: 1,
      snapshot,
      geometry,
      previousPrediction: previous,
      pending: [],
      previousRenderOffset: { x: 1, z: 1 },
    });
    expect(snapped?.snapped).toBe(true);
    expect(snapped?.renderOffset).toEqual({ x: 0, z: 0 });
    expect(RECONCILE_SNAP_DISTANCE).toBe(0.75);
  });

  it("snaps when server dash state disagrees with prediction", () => {
    const snapshot = makeSnapshot();
    const geometry = geometryFromRoomScene(snapshot.roomScene);
    const previous = createPlayerSimState({ dashTicksRemaining: 2, dashDirX: 1 });
    const result = reconcileFrame({
      frame: frameAt(2, 0, { a: 2 }),
      localActorId: 1,
      snapshot,
      geometry,
      previousPrediction: previous,
      pending: [],
      previousRenderOffset: { x: 0, z: 0 },
    });
    expect(result?.snapped).toBe(true);
    expect(result?.state.dashTicksRemaining).toBe(0);
  });

  it("decays render offsets exponentially with a 35 ms half-life", () => {
    const decayed = decayRenderOffset({ x: 0.4, z: -0.2 }, 35);
    expect(decayed.x).toBeCloseTo(0.2);
    expect(decayed.z).toBeCloseTo(-0.1);
    expect(decayRenderOffset({ x: 0.0001, z: 0 }, 35)).toEqual({ x: 0, z: 0 });
  });
});

describe("input sampler", () => {
  const rawMove: RawInputSample = {
    moveX: 1,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    fire: false,
    dash: false,
    interact: false,
  };

  it("samples at 20 Hz independent of render FPS and caps 3 samples per frame", () => {
    const sampler60 = new InputSampler();
    const count60 = { n: 0 };
    const sampler144 = new InputSampler();
    const count144 = { n: 0 };
    const samplerBurst = new InputSampler();
    const countBurst = { n: 0 };
    for (let i = 0; i < 60; i += 1) {
      for (const frame of sampler60.advance(1000 / 60, () => rawMove, {}, GEOMETRY)) {
        void frame;
        count60.n += 1;
      }
    }
    for (let i = 0; i < 144; i += 1) {
      for (const frame of sampler144.advance(1000 / 144, () => rawMove, {}, GEOMETRY)) {
        void frame;
        count144.n += 1;
      }
    }
    const burst = samplerBurst.advance(250, () => rawMove, {}, GEOMETRY);
    countBurst.n = burst.length;
    expect(count60.n).toBeGreaterThanOrEqual(19);
    expect(count60.n).toBeLessThanOrEqual(20);
    expect(count144.n).toBeGreaterThanOrEqual(19);
    expect(count144.n).toBeLessThanOrEqual(20);
    expect(countBurst.n).toBe(3);
  });

  it("starts at seq 0, predicts movement, and resets on a new epoch", () => {
    const sent: number[] = [];
    const sampler = new InputSampler({ onSend: (frame) => sent.push(frame.seq) });
    const snapshot = makeSnapshot();
    const env = { snapshot, geometry: GEOMETRY, localActorId: 1 };
    sampler.handleFrame(frameAt(0, 0), env);
    const [first] = sampler.advance(50, () => rawMove, {}, GEOMETRY);
    expect(first?.seq).toBe(0);
    expect(first?.viewTick).toBe(0);
    expect(sampler.getPredictedState()?.x).toBeCloseTo(5.2 * 0.05);
    const [second] = sampler.advance(50, () => rawMove, {}, GEOMETRY);
    expect(second?.seq).toBe(1);
    expect(sampler.getPending()).toHaveLength(2);
    expect(sampler.getRenderTick()).toBe(0);

    sampler.handleFrame(frameAt(3, 0, { e: 2, a: 0 }), env);
    expect(sampler.getEpoch()).toBe(2);
    expect(sampler.getPending()).toHaveLength(0);
    const [afterEpoch] = sampler.advance(50, () => rawMove, {}, GEOMETRY);
    expect(afterEpoch?.seq).toBe(0);
    expect(afterEpoch?.viewTick).toBe(1);
    expect(sent).toEqual([0, 1, 0]);
  });

  it("applies Big Boots and ember carrying speed in prediction", () => {
    const sampler = new InputSampler();
    const snapshot = makeSnapshot([{ id: "big_boots", tier: 2 }]);
    const env = { snapshot, geometry: GEOMETRY, localActorId: 1 };
    sampler.handleFrame(
      frameAt(0, 0, { p: [playerTuple(0, 0, { 8: PLAYER_FLAG_BITS.carryingEmber })] }),
      env,
    );
    sampler.advance(50, () => rawMove, movementModifiers(snapshot, true), GEOMETRY);
    expect(sampler.getPredictedState()?.x).toBeCloseTo(5.2 * 1.2 * 0.85 * 0.05);
  });

  it("reconciles under simulated latency and drops acked pending inputs", () => {
    const snapshot = makeSnapshot();
    const geometry = geometryFromRoomScene(snapshot.roomScene);
    const sampler = new InputSampler();
    const env = { snapshot, geometry, localActorId: 1 };
    let server = createPlayerSimState({ x: 0, z: 0, facingX: 1, facingZ: 0 });
    sampler.handleFrame(frameAt(0, 0), env);

    // Client samples 6 inputs ahead while the server processes a delayed stream.
    for (let tick = 0; tick < 6; tick += 1) {
      sampler.advance(50, () => rawMove, {}, geometry);
    }
    const sent = sampler.getPending();
    expect(sent).toHaveLength(6);

    // Server acked only the first 3 inputs; a frame arrives with a 3-input RTT delay.
    const acked = sent.slice(0, 3);
    for (const item of acked) {
      server = stepPlayer(server, simInputFromInputFrame(item.input), geometry, {}).state;
    }
    const serverX = server.x;
    const reconciled = sampler.handleFrame(frameAt(4, serverX, { a: 2 }), env);
    expect(reconciled?.pending).toHaveLength(3);
    expect(reconciled?.snapped).toBe(false);
    expect(reconciled?.state.x).toBeCloseTo(5.2 * 0.05 * 6);
    expect(reconciled?.correctionMagnitude).toBeLessThan(0.75);

    // The remaining 3 inputs are applied server-side and acked; prediction matches exactly.
    for (const item of sent.slice(3)) {
      server = stepPlayer(server, simInputFromInputFrame(item.input), geometry, {}).state;
    }
    const finalResult = sampler.handleFrame(frameAt(7, server.x, { a: 5 }), env);
    expect(finalResult?.pending).toHaveLength(0);
    expect(finalResult?.state.x).toBeCloseTo(server.x);
    expect(sampler.getPredictedState()?.x).toBeCloseTo(server.x);

    // Late/out-of-order frames older than the latest tick are ignored.
    const stale = sampler.handleFrame(frameAt(6, server.x + 0.01, { a: 5 }), env);
    expect(stale).toBeNull();
  });
});

describe("cosmetic shots and net store", () => {
  it("pools cosmetic tracers with a short TTL", () => {
    const pool = new CosmeticShotPool(2);
    pool.add(1000, 0, 0, 0, 0, 1, 0);
    pool.add(1010, 1, 0, 1, 0, 0, 1);
    pool.add(1020, 2, 0, -1, 0, 0, 1);
    expect(pool.getActive(1020)).toHaveLength(2);
    expect(pool.getActive(1010 + COSMETIC_SHOT_TTL_MS + 1)).toHaveLength(1);
    expect(pool.getActive(2000)).toHaveLength(0);
  });

  it("buffers frames and events in the net store and clears on reset", () => {
    const store = createNetStore();
    const frames: number[] = [];
    store.subscribeFrames((frame) => frames.push(frame.t));
    const eventsSpy = vi.fn();
    store.subscribeEvents(eventsSpy);
    store.pushFrame(frameAt(0, 0), 0);
    store.pushFrame(frameAt(1, 1), 50);
    store.pushFrame(frameAt(0, 0), 0);
    expect(frames).toEqual([0, 1]);
    expect(store.getLatestTick()).toBe(1);
    store.pushEvents({ e: 1, t: 1, ev: [["bonk", 1, 2, 0, 0]] });
    expect(store.drainEvents()).toHaveLength(1);
    expect(eventsSpy).toHaveBeenCalledTimes(1);
    expect(store.drainEvents()).toHaveLength(0);
    store.resetRoom();
    expect(store.getLatestFrame()).toBeNull();
    expect(store.getFrameBuffer().size()).toBe(0);
  });
});
