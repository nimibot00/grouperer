import type { GameFrame, InputFrame, RoomSnapshot } from "@grouperer/protocol";
import type { PlayerSimModifiers, PlayerSimState, StaticGeometry } from "@grouperer/sim";
import { stepPlayer } from "@grouperer/sim";
import { findPlayerTuple } from "../lib/players.js";
import { clampAxis } from "./aim.js";
import {
  carryingEmberFromTuple,
  decayRenderOffset,
  MAX_FRAME_DELTA_MS,
  MAX_SAMPLES_PER_FRAME,
  movementModifiers,
  type PendingInput,
  type ReconcileResult,
  type RenderOffset,
  reconcileFrame,
  SAMPLE_INTERVAL_MS,
  simInputFromInputFrame,
} from "./prediction.js";

export const INPUT_EPOCH_START_SEQ = -1;
export const MAX_PENDING_INPUTS = 32;
export const VIEW_TICK_DELAY = 2;

export interface RawInputSample {
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly fire: boolean;
  readonly dash: boolean;
  readonly interact: boolean;
}

export interface SamplerFrameEnvironment {
  readonly snapshot: RoomSnapshot;
  readonly geometry: StaticGeometry;
  readonly localActorId: number;
}

export interface InputSamplerOptions {
  readonly onSend?: (frame: InputFrame) => void;
}

/**
 * Client 20 Hz input sampler: fixed 50 ms accumulator capped at 3 samples per render frame,
 * sequence/epoch handling, local `sim.stepPlayer` prediction and reconciliation (C2 sections 2, 6).
 */
export class InputSampler {
  private epoch = 0;
  private seq = INPUT_EPOCH_START_SEQ;
  private accumulatorMs = 0;
  private latestFrameTick = 0;
  private pendingInputs: PendingInput[] = [];
  private predictedState: PlayerSimState | null = null;
  private renderOffset: RenderOffset = { x: 0, z: 0 };
  private readonly onSend: ((frame: InputFrame) => void) | undefined;

  constructor(options: InputSamplerOptions = {}) {
    this.onSend = options.onSend;
  }

  getEpoch(): number {
    return this.epoch;
  }

  getSeq(): number {
    return this.seq;
  }

  getLatestFrameTick(): number {
    return this.latestFrameTick;
  }

  getRenderTick(): number {
    return Math.max(0, this.latestFrameTick - VIEW_TICK_DELAY);
  }

  getPredictedState(): PlayerSimState | null {
    return this.predictedState;
  }

  getPending(): readonly PendingInput[] {
    return this.pendingInputs;
  }

  getRenderOffset(): RenderOffset {
    return this.renderOffset;
  }

  resetEpoch(epoch: number): void {
    this.epoch = epoch;
    this.seq = INPUT_EPOCH_START_SEQ;
    this.accumulatorMs = 0;
    this.pendingInputs = [];
    this.predictedState = null;
    this.renderOffset = { x: 0, z: 0 };
    this.latestFrameTick = 0;
  }

  /**
   * Apply an authoritative frame. Older epochs are ignored; a newer epoch clears pending inputs
   * and resets `seq = 0` for the next sample.
   */
  handleFrame(frame: GameFrame, env: SamplerFrameEnvironment): ReconcileResult | null {
    if (frame.e < this.epoch) return null;
    if (frame.e > this.epoch) this.resetEpoch(frame.e);
    if (frame.t < this.latestFrameTick) return null;
    this.latestFrameTick = Math.max(this.latestFrameTick, frame.t);
    const result = reconcileFrame({
      frame,
      localActorId: env.localActorId,
      snapshot: env.snapshot,
      geometry: env.geometry,
      previousPrediction: this.predictedState,
      pending: this.pendingInputs,
      previousRenderOffset: this.renderOffset,
    });
    if (result === null) return null;
    this.predictedState = result.state;
    this.pendingInputs = result.pending;
    this.renderOffset = result.renderOffset;
    return result;
  }

  /** Generate one sequenced InputFrame, predict locally and optionally send it. */
  sample(
    raw: RawInputSample,
    modifiers: PlayerSimModifiers,
    geometry: StaticGeometry | null,
  ): InputFrame {
    this.seq += 1;
    const frame: InputFrame = {
      seq: this.seq,
      moveX: clampAxis(raw.moveX),
      moveY: clampAxis(raw.moveY),
      aimX: clampAxis(raw.aimX),
      aimY: clampAxis(raw.aimY),
      fire: raw.fire,
      dash: raw.dash,
      interact: raw.interact,
      viewTick: Math.max(0, Math.trunc(this.latestFrameTick - VIEW_TICK_DELAY)),
    };
    if (this.predictedState !== null && geometry !== null) {
      const predicted = stepPlayer(
        this.predictedState,
        simInputFromInputFrame(frame),
        geometry,
        modifiers,
      );
      this.predictedState = predicted.state;
      this.pendingInputs.push({ seq: frame.seq, input: frame });
      if (this.pendingInputs.length > MAX_PENDING_INPUTS) this.pendingInputs.shift();
    }
    this.onSend?.(frame);
    return frame;
  }

  /**
   * Advance the fixed 20 Hz accumulator by a render-frame delta (clamped), sampling up to
   * 3 inputs. A null sample (blocked/help/hidden) discards accumulated time.
   */
  advance(
    dtMs: number,
    rawFactory: () => RawInputSample | null,
    modifiers: PlayerSimModifiers,
    geometry: StaticGeometry | null,
  ): InputFrame[] {
    const clamped = Number.isFinite(dtMs) ? Math.max(0, Math.min(MAX_FRAME_DELTA_MS, dtMs)) : 0;
    this.accumulatorMs += clamped;
    const frames: InputFrame[] = [];
    let samples = 0;
    while (this.accumulatorMs >= SAMPLE_INTERVAL_MS && samples < MAX_SAMPLES_PER_FRAME) {
      const raw = rawFactory();
      if (raw === null) {
        this.accumulatorMs = 0;
        break;
      }
      this.accumulatorMs -= SAMPLE_INTERVAL_MS;
      frames.push(this.sample(raw, modifiers, geometry));
      samples += 1;
    }
    if (samples >= MAX_SAMPLES_PER_FRAME) {
      this.accumulatorMs = Math.min(this.accumulatorMs, SAMPLE_INTERVAL_MS);
    }
    return frames;
  }

  decayOffset(dtMs: number): RenderOffset {
    this.renderOffset = decayRenderOffset(this.renderOffset, dtMs);
    return this.renderOffset;
  }
}

export function modifiersForCurrentFrame(
  snapshot: RoomSnapshot,
  frame: GameFrame | null,
  localActorId: number,
): PlayerSimModifiers {
  const tuple = frame === null ? undefined : findPlayerTuple(frame, localActorId);
  return movementModifiers(snapshot, carryingEmberFromTuple(tuple));
}
