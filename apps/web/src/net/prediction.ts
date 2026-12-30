import {
  type GameFrame,
  type InputFrame,
  PLAYER_FLAG_BITS,
  type PlayerTuple,
  type RoomSnapshot,
} from "@grouperer/protocol";
import {
  DASH_TICKS,
  type PlayerSimModifiers,
  type PlayerSimState,
  type StaticGeometry,
  stepPlayer,
} from "@grouperer/sim";

export const RECONCILE_SNAP_DISTANCE = 0.75;
export const CORRECTION_HALF_LIFE_MS = 35;
export const SAMPLE_INTERVAL_MS = 50;
export const MAX_SAMPLES_PER_FRAME = 3;
export const MAX_FRAME_DELTA_MS = 250;

export interface PendingInput {
  readonly seq: number;
  readonly input: InputFrame;
}

export interface RenderOffset {
  x: number;
  z: number;
}

export function simInputFromInputFrame(input: InputFrame): {
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  dash: boolean;
} {
  return {
    moveX: input.moveX,
    moveZ: input.moveY,
    aimX: input.aimX,
    aimZ: input.aimY,
    dash: input.dash,
  };
}

export function bigBootsTier(snapshot: RoomSnapshot | null): number {
  const boon = snapshot?.run?.boons.find((item) => item.id === "big_boots");
  if (boon === undefined) return 0;
  return Math.max(0, Math.min(2, Math.trunc(boon.tier)));
}

export function movementModifiers(
  snapshot: RoomSnapshot | null,
  carryingEmber: boolean,
): PlayerSimModifiers {
  return {
    moveSpeedMult: 1 + 0.1 * bigBootsTier(snapshot),
    carryEmber: carryingEmber,
  };
}

export function carryingEmberFromTuple(tuple: PlayerTuple | undefined): boolean {
  if (tuple === undefined) return false;
  return (tuple[8] & PLAYER_FLAG_BITS.carryingEmber) !== 0;
}

/** Build the authoritative base-player sim state from a compact frame tuple. */
export function createPredictionState(
  tuple: PlayerTuple,
  previous: PlayerSimState | null,
): PlayerSimState {
  const aimX = tuple[3];
  const aimZ = tuple[4];
  const aimLength = Math.hypot(aimX, aimZ);
  const facingX = aimLength > 1e-6 ? aimX / aimLength : (previous?.facingX ?? 0);
  const facingZ = aimLength > 1e-6 ? aimZ / aimLength : (previous?.facingZ ?? -1);
  const serverDashing = (tuple[8] & PLAYER_FLAG_BITS.dashing) !== 0;
  const previousDashTicks = previous?.dashTicksRemaining ?? 0;
  const dashTicksRemaining = serverDashing
    ? previousDashTicks > 0
      ? previousDashTicks
      : Math.min(DASH_TICKS, 1)
    : 0;
  const dashIFrameTicksRemaining = serverDashing
    ? Math.max(previous?.dashIFrameTicksRemaining ?? 0, 1)
    : 0;
  return {
    x: tuple[1],
    z: tuple[2],
    facingX,
    facingZ,
    dashTicksRemaining,
    dashIFrameTicksRemaining,
    dashCooldownTicks: tuple[9],
    dashDirX: previous?.dashDirX ?? facingX,
    dashDirZ: previous?.dashDirZ ?? facingZ,
  };
}

export function geometryFromRoomScene(scene: RoomSnapshot["roomScene"]): StaticGeometry {
  if (scene === undefined) {
    return { bounds: { halfW: 16, halfD: 12 }, circles: [] };
  }
  return {
    bounds: { halfW: scene.halfW, halfD: scene.halfD },
    circles: scene.staticCircles.map((circle) => ({ x: circle.x, z: circle.z, r: circle.r })),
  };
}

export interface ReconcileOptions {
  readonly frame: GameFrame;
  readonly localActorId: number;
  readonly snapshot: RoomSnapshot;
  readonly geometry: StaticGeometry;
  readonly previousPrediction: PlayerSimState | null;
  readonly pending: readonly PendingInput[];
  readonly previousRenderOffset: RenderOffset;
}

export interface ReconcileResult {
  readonly state: PlayerSimState;
  readonly pending: PendingInput[];
  readonly renderOffset: RenderOffset;
  readonly snapped: boolean;
  readonly correctionMagnitude: number;
}

/**
 * Apply an authoritative frame: drop acked inputs, replay the unacked tail through
 * `sim.stepPlayer`, and smooth the correction into a decaying render offset (C2 section 6).
 */
export function reconcileFrame(options: ReconcileOptions): ReconcileResult | null {
  const { frame, localActorId, snapshot, geometry, previousPrediction, previousRenderOffset } =
    options;
  const tuple = frame.p.find((item) => item[0] === localActorId);
  if (tuple === undefined) return null;

  const remainingPending = options.pending.filter((item) => item.seq > frame.a);
  const base = createPredictionState(tuple, previousPrediction);
  const modifiers = movementModifiers(snapshot, carryingEmberFromTuple(tuple));
  let replayed: PlayerSimState = base;
  for (const pending of remainingPending) {
    replayed = stepPlayer(
      replayed,
      simInputFromInputFrame(pending.input),
      geometry,
      modifiers,
    ).state;
  }

  const predictedWasDashing = (previousPrediction?.dashTicksRemaining ?? 0) > 0;
  const serverDashing = (tuple[8] & PLAYER_FLAG_BITS.dashing) !== 0;
  const dashDisagrees = previousPrediction !== null && predictedWasDashing !== serverDashing;

  let correctionMagnitude = 0;
  if (previousPrediction !== null) {
    correctionMagnitude = Math.hypot(
      replayed.x - previousPrediction.x,
      replayed.z - previousPrediction.z,
    );
  }
  const snapped = dashDisagrees || correctionMagnitude > RECONCILE_SNAP_DISTANCE;

  let renderOffset: RenderOffset;
  if (snapped || previousPrediction === null) {
    renderOffset = { x: 0, z: 0 };
  } else {
    renderOffset = {
      x: previousRenderOffset.x + (replayed.x - previousPrediction.x),
      z: previousRenderOffset.z + (replayed.z - previousPrediction.z),
    };
  }

  return {
    state: replayed,
    pending: remainingPending,
    renderOffset,
    snapped,
    correctionMagnitude,
  };
}

export function decayRenderOffset(offset: RenderOffset, dtMs: number): RenderOffset {
  if (!Number.isFinite(dtMs) || dtMs <= 0) return { x: offset.x, z: offset.z };
  const factor = 2 ** (-dtMs / CORRECTION_HALF_LIFE_MS);
  const x = offset.x * factor;
  const z = offset.z * factor;
  if (Math.hypot(x, z) < 0.001) return { x: 0, z: 0 };
  return { x, z };
}
