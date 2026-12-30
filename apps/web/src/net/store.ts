import type { GameEvents, GameFrame, Notice, RoomSnapshot } from "@grouperer/protocol";
import { shouldApplySnapshot } from "@grouperer/protocol";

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
  /** Frame/event hooks extended with interpolation buffering in F-046. */
  pushFrame(frame: GameFrame): void;
  pushEvents(events: GameEvents): void;
  getLatestFrame(): GameFrame | null;
}

export function createNetStore(): NetStore {
  let state: NetStoreState = {
    snapshot: null,
    snapshotVersion: null,
    connection: { status: "idle" },
  };
  let latestFrame: GameFrame | null = null;
  const shownNotices = new Set<string>();
  const listeners = new Set<() => void>();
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
      latestFrame = null;
      setState({ ...state, snapshot: null, snapshotVersion: null });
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
    pushFrame(frame) {
      if (
        latestFrame === null ||
        frame.e > latestFrame.e ||
        (frame.e === latestFrame.e && frame.t >= latestFrame.t)
      ) {
        latestFrame = frame;
      }
    },
    pushEvents(_events) {
      // Event delivery is consumed by the FX/audio layer in F-049.
    },
    getLatestFrame() {
      return latestFrame;
    },
  };
}

export const appNetStore = createNetStore();
