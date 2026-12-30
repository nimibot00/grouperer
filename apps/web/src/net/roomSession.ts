import type { GameFrame, InputFrame, RoomSnapshot } from "@grouperer/protocol";
import type { StaticGeometry } from "@grouperer/sim";
import { findPlayerTuple, localActorId } from "../lib/players.js";
import { groundPointFromRay, pointerAim } from "./aim.js";
import { sendInputFrame } from "./client.js";
import { CosmeticShotPool } from "./cosmetics.js";
import { type AimResolver, InputController } from "./inputController.js";
import { InputSampler, modifiersForCurrentFrame, type RawInputSample } from "./inputSampler.js";
import { geometryFromRoomScene } from "./prediction.js";
import type { NetStore } from "./store.js";

export type AutopilotProvider = (snapshot: RoomSnapshot, frame: GameFrame) => RawInputSample | null;

export interface RoomSessionOptions {
  readonly store: NetStore;
  readonly sendInput?: (frame: InputFrame) => void;
  readonly now?: () => number;
  readonly scheduleFrame?: (callback: (timeMs: number) => void) => number;
  readonly cancelFrame?: (handle: number) => void;
}

/**
 * Per-room runtime that binds DOM input, the 20 Hz sampler, prediction and socket input sends.
 * The R3F view reads predicted/render state from this session through refs (never React state).
 */
export class RoomSession {
  readonly sampler: InputSampler;
  readonly controller: InputController;
  readonly cosmetics = new CosmeticShotPool();
  private readonly store: NetStore;
  private readonly now: () => number;
  private readonly scheduleFrame: (callback: (timeMs: number) => void) => number;
  private readonly cancelFrame: (handle: number) => void;
  private aimResolver: AimResolver | null = null;
  private autopilot: AutopilotProvider | null = null;
  private unsubscribeFrames: (() => void) | null = null;
  private rafHandle: number | null = null;
  private lastFrameTimeMs: number | null = null;
  private started = false;

  constructor(options: RoomSessionOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => performance.now());
    this.scheduleFrame =
      options.scheduleFrame ?? ((callback) => window.requestAnimationFrame(callback));
    this.cancelFrame = options.cancelFrame ?? ((handle) => window.cancelAnimationFrame(handle));
    this.controller = new InputController();
    this.sampler = new InputSampler({
      onSend: options.sendInput ?? ((frame) => sendInputFrame(frame)),
    });
    this.unsubscribeFrames = this.store.subscribeFrames((frame) => {
      this.handleFrame(frame);
    });
    const existing = this.store.getLatestFrame();
    if (existing !== null) this.handleFrame(existing);
  }

  setAimResolver(resolver: AimResolver | null): void {
    this.aimResolver = resolver;
  }

  /** E2E build-only automation hook: still produces ordinary server-validated input intents. */
  setAutopilot(provider: AutopilotProvider | null): void {
    this.autopilot = provider;
  }

  /** Build a pointer→ground resolver from a camera ray function supplied by the R3F camera. */
  static rayResolver(
    rayForClient: (
      clientX: number,
      clientY: number,
    ) => {
      readonly origin: { readonly x: number; readonly y: number; readonly z: number };
      readonly direction: { readonly x: number; readonly y: number; readonly z: number };
    } | null,
    bounds: { readonly halfW: number; readonly halfD: number },
  ): AimResolver {
    return (clientX, clientY, player) => {
      const point = groundPointFromRay(rayForClient(clientX, clientY));
      const result = pointerAim({
        point,
        playerX: player.x,
        playerZ: player.z,
        facingX: player.facingX,
        facingZ: player.facingZ,
        halfW: bounds.halfW,
        halfD: bounds.halfD,
      });
      return { aimX: result.aimX, aimY: result.aimY, pointX: result.pointX, pointZ: result.pointZ };
    };
  }

  start(surface?: HTMLElement): void {
    if (this.started) return;
    this.started = true;
    this.controller.attach(surface);
    this.scheduleNext();
  }

  stop(): void {
    this.started = false;
    if (this.rafHandle !== null) this.cancelFrame(this.rafHandle);
    this.rafHandle = null;
    this.lastFrameTimeMs = null;
    this.controller.detach();
  }

  dispose(): void {
    this.stop();
    this.unsubscribeFrames?.();
    this.unsubscribeFrames = null;
  }

  /** Exposed for tests and the renderer; advances one render frame manually. */
  step(dtMs: number, nowMs: number = this.now()): InputFrame[] {
    const snapshot = this.store.getState().snapshot;
    if (snapshot === null || snapshot.phase !== "room") return [];
    const geometry = geometryFromRoomScene(snapshot.roomScene);
    const actorId = localActorId(snapshot);
    const modifierSnapshot = snapshot;
    const latestFrame = this.store.getLatestFrame();
    const modifiers = modifiersForCurrentFrame(modifierSnapshot, latestFrame, actorId);
    this.controller.setBlocked(shouldBlockInput(snapshot, this.store));
    this.sampler.decayOffset(dtMs);
    const frames = this.sampler.advance(dtMs, () => this.collectRaw(geometry), modifiers, geometry);
    for (const frame of frames) {
      if (!frame.fire) continue;
      const predicted = this.sampler.getPredictedState();
      if (predicted === null) continue;
      this.cosmetics.add(
        nowMs,
        predicted.x,
        predicted.z,
        frame.aimX,
        frame.aimY,
        predicted.facingX,
        predicted.facingZ,
      );
    }
    return frames;
  }

  private scheduleNext(): void {
    if (!this.started) return;
    this.rafHandle = this.scheduleFrame((timeMs) => {
      this.rafHandle = null;
      if (!this.started) return;
      const nowMs = this.now();
      const previous = this.lastFrameTimeMs;
      this.lastFrameTimeMs = timeMs;
      const dtMs = previous === null ? 0 : Math.max(0, timeMs - previous);
      if (typeof document !== "undefined" && document.hidden) {
        this.controller.clearHeld();
      } else {
        this.step(dtMs, nowMs);
      }
      this.scheduleNext();
    });
  }

  private collectRaw(geometry: StaticGeometry): RawInputSample | null {
    const snapshot = this.store.getState().snapshot;
    if (snapshot === null) return null;
    const buffer = this.store.getFrameBuffer();
    const latest = buffer.latest();
    if (latest === null || latest.s !== "active") {
      this.controller.clearHeld();
      return null;
    }
    this.controller.setBlocked(shouldBlockInput(snapshot, this.store));
    const actorId = localActorId(snapshot);
    const localTuple = findPlayerTuple(latest, actorId);
    if (localTuple === undefined) return null;
    const status = localTuple[7];
    if (status === 2) return null;
    if (this.autopilot !== null) {
      if (this.controller.isBlocked()) return null;
      const automated = this.autopilot(snapshot, latest);
      if (automated === null) return null;
      if (status === 1) {
        return { ...automated, fire: false, dash: false, interact: false };
      }
      return automated;
    }
    const raw = this.controller.sampleRaw(this.sampler.getPredictedState(), this.resolveAim());
    if (raw === null) return null;
    if (status === 1) {
      return { ...raw, fire: false, dash: false, interact: false };
    }
    void geometry;
    return raw;
  }

  private resolveAim(): AimResolver {
    return (clientX, clientY, player) => {
      if (this.aimResolver !== null) return this.aimResolver(clientX, clientY, player);
      return { aimX: player.facingX, aimY: player.facingZ };
    };
  }

  private handleFrame(frame: GameFrame): void {
    const snapshot = this.store.getState().snapshot;
    if (snapshot === null || snapshot.phase !== "room") return;
    const actorId = localActorId(snapshot);
    if (findPlayerTuple(frame, actorId) === undefined) return;
    this.sampler.handleFrame(frame, {
      snapshot,
      geometry: geometryFromRoomScene(snapshot.roomScene),
      localActorId: actorId,
    });
  }
}

function shouldBlockInput(snapshot: RoomSnapshot, store: NetStore): boolean {
  if (store.isInputBlocked()) return true;
  if (store.getState().connection.status === "replaced") return true;
  if (store.getState().connection.status === "reconnecting") return true;
  if (snapshot.roomMeta?.roomPhase !== undefined && snapshot.roomMeta.roomPhase !== "active") {
    // Frames drive intro/cleared/failed; snapshot can be stale, so this is only a fallback.
    const buffer = store.getFrameBuffer();
    const latest = buffer.latest();
    if (latest === null) return true;
  }
  return false;
}
