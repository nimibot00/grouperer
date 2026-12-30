import type {
  GameEvents,
  GameEventTuple,
  GameFrame,
  Notice,
  RoomSnapshot,
} from "@grouperer/protocol";
import { shouldApplySnapshot } from "@grouperer/protocol";
import { FrameBuffer } from "./interpolation.js";

export type ConnectionStatus =
  "idle" | "connecting" | "connected" | "reconnecting" | "replaced" | "error";

export interface ConnectionState {
  readonly status: ConnectionStatus;
  readonly errorCode?: string;
}

export interface NetStoreState {
  readonly snapshot: RoomSnapshot | null;
  readonly snapshotVersion: number | null;
  readonly connection: ConnectionState;
}

export type FrameListener = (frame: GameFrame) => void;
export type EventsListener = (events: GameEvents) => void;

export interface NetStore {
  getState(): NetStoreState;
  /** Apply a room snapshot if it is newer than the last applied version. */
  applySnapshot(snapshot: RoomSnapshot): boolean;
  /** Clear room state after leaving or being removed from a room. */
  resetRoom(): void;
  setConnection(connection: ConnectionState): void;
  subscribe(listener: () => void): () => void;
  /** Returns the current snapshot notice once per snapshot version, else null. */
  consumeNotice(): Notice | null;
  /** Block local input sampling while help/confirm overlays are open. */
  setInputBlocked(blocked: boolean): void;
  /** Separate orientation block so overlay/portrait reasons do not clobber each other. */
  setOrientationBlocked(blocked: boolean): void;
  isInputBlocked(): boolean;
  pushFrame(frame: GameFrame, arrivalMs?: number): void;
  pushEvents(events: GameEvents): void;
  subscribeFrames(listener: FrameListener): () => void;
  subscribeEvents(listener: EventsListener): () => void;
  drainEvents(): GameEventTuple[];
  getLatestFrame(): GameFrame | null;
  getFrameBuffer(): FrameBuffer;
  getLatestTick(): number;
  getLatestEpoch(): number;
}

function defaultNowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

export function createNetStore(): NetStore {
  let state: NetStoreState = {
    snapshot: null,
    snapshotVersion: null,
    connection: { status: "idle" },
  };
  const frameBuffer = new FrameBuffer();
  let inputBlocked = false;
  let orientationBlocked = false;
  let eventsQueue: GameEventTuple[] = [];
  let eventCounter = 0;
  const shownNotices = new Set<string>();
  const listeners = new Set<() => void>();
  const frameListeners = new Set<FrameListener>();
  const eventListeners = new Set<EventsListener>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };
  const setState = (next: NetStoreState): void => {
    state = next;
    notify();
  };

  return {
    getState: () => state,
    applySnapshot(snapshot) {
      if (!shouldApplySnapshot(state.snapshotVersion, snapshot.v)) return false;
      setState({ ...state, snapshot, snapshotVersion: snapshot.v });
      return true;
    },
    resetRoom() {
      frameBuffer.reset();
      inputBlocked = false;
      orientationBlocked = false;
      eventsQueue = [];
      setState({ ...state, snapshot: null, snapshotVersion: null });
    },
    setInputBlocked(blocked) {
      inputBlocked = blocked;
    },
    setOrientationBlocked(blocked) {
      orientationBlocked = blocked;
    },
    isInputBlocked() {
      return inputBlocked || orientationBlocked;
    },
    setConnection(connection) {
      if (
        state.connection.status === connection.status &&
        state.connection.errorCode === connection.errorCode
      ) {
        return;
      }
      setState({ ...state, connection });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    consumeNotice() {
      const snapshot = state.snapshot;
      if (snapshot === null || snapshot.notice === undefined) return null;
      const key = `${String(snapshot.v)}:${snapshot.notice.code}:${snapshot.notice.message}`;
      if (shownNotices.has(key)) return null;
      shownNotices.add(key);
      return snapshot.notice;
    },
    pushFrame(frame, arrivalMs = defaultNowMs()) {
      if (!frameBuffer.push(frame, arrivalMs)) return;
      for (const listener of frameListeners) listener(frame);
    },
    pushEvents(events) {
      if (events.e < frameBuffer.getEpoch()) return;
      for (const tuple of events.ev) {
        eventsQueue.push(tuple);
        eventCounter += 1;
      }
      if (eventCounter > 1024) {
        const drop = eventCounter - 512;
        eventsQueue = eventsQueue.slice(drop);
        eventCounter = eventsQueue.length;
      }
      for (const listener of eventListeners) listener(events);
    },
    subscribeFrames(listener) {
      frameListeners.add(listener);
      return () => {
        frameListeners.delete(listener);
      };
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
    drainEvents() {
      const drained = eventsQueue;
      eventsQueue = [];
      eventCounter = 0;
      return drained;
    },
    getLatestFrame() {
      return frameBuffer.latest();
    },
    getFrameBuffer() {
      return frameBuffer;
    },
    getLatestTick() {
      return frameBuffer.latestTick();
    },
    getLatestEpoch() {
      return frameBuffer.getEpoch();
    },
  };
}

export const appNetStore = createNetStore();
