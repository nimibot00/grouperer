import {
  type GameEvents,
  GameEventsSchema,
  type GameFrame,
  GameFrameSchema,
  RoomSnapshotSchema,
} from "@grouperer/protocol";
import { io, type Socket } from "socket.io-client";
import type { NetStore } from "./store.js";

export interface SocketLike {
  connected: boolean;
  connect(): void;
  disconnect(): void;
  on(event: string, listener: (...args: never[]) => void): unknown;
  off(event: string, listener: (...args: never[]) => void): unknown;
  emit(event: string, ...args: unknown[]): unknown;
}

export interface SocketHandlers {
  onDisconnect?: (reason: string, store: NetStore) => void;
  onConnectError?: (code: string | undefined, store: NetStore) => void;
  onReplaced?: (store: NetStore) => void;
  onFrame?: (frame: GameFrame) => void;
  onEvents?: (events: GameEvents) => void;
}

export function createGameSocket(url?: string): Socket {
  return io(url ?? window.location.origin, {
    path: "/socket.io/",
    transports: ["websocket"],
    withCredentials: true,
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 400,
    reconnectionDelayMax: 3000,
  });
}

/** Wire Socket.IO server events into the mutable net store (F-042/F-046). */
export function attachSocketBridge(
  socket: SocketLike,
  store: NetStore,
  handlers: SocketHandlers = {},
): () => void {
  const onConnect = (): void => {
    store.setConnection({ status: "connected" });
  };
  const onDisconnect = (reason: string): void => {
    if (store.getState().connection.status === "replaced") return;
    if (handlers.onDisconnect) handlers.onDisconnect(reason, store);
    else store.setConnection({ status: "reconnecting" });
  };
  const onConnectError = (error: unknown): void => {
    const data = (error as { data?: { code?: string } } | null)?.data;
    const code = data?.code;
    if (handlers.onConnectError) {
      handlers.onConnectError(code, store);
      return;
    }
    if (code !== undefined) {
      store.setConnection({ status: "error", errorCode: code });
      return;
    }
    const current = store.getState();
    if (current.snapshot !== null || current.connection.status === "connected") {
      store.setConnection({ status: "reconnecting" });
    } else {
      store.setConnection({ status: "error" });
    }
  };
  const onSnapshot = (raw: unknown): void => {
    const parsed = RoomSnapshotSchema.safeParse(raw);
    if (!parsed.success) return;
    store.applySnapshot(parsed.data);
  };
  const onFrame = (raw: unknown): void => {
    const parsed = GameFrameSchema.safeParse(raw);
    if (!parsed.success) return;
    store.pushFrame(parsed.data);
    handlers.onFrame?.(parsed.data);
  };
  const onEvents = (raw: unknown): void => {
    const parsed = GameEventsSchema.safeParse(raw);
    if (!parsed.success) return;
    store.pushEvents(parsed.data);
    handlers.onEvents?.(parsed.data);
  };
  const onReplaced = (): void => {
    store.setConnection({ status: "replaced" });
    handlers.onReplaced?.(store);
  };

  socket.on("connect", onConnect as never);
  socket.on("disconnect", onDisconnect as never);
  socket.on("connect_error", onConnectError as never);
  socket.on("room:snapshot", onSnapshot as never);
  socket.on("game:frame", onFrame as never);
  socket.on("game:events", onEvents as never);
  socket.on("session:replaced", onReplaced as never);

  return () => {
    socket.off("connect", onConnect as never);
    socket.off("disconnect", onDisconnect as never);
    socket.off("connect_error", onConnectError as never);
    socket.off("room:snapshot", onSnapshot as never);
    socket.off("game:frame", onFrame as never);
    socket.off("game:events", onEvents as never);
    socket.off("session:replaced", onReplaced as never);
  };
}

/** Send a client command over the socket and await its ack (C7 section 2). */
export function sendCommand<T = undefined>(
  socket: SocketLike,
  name: string,
  payload: unknown,
  timeoutMs = 5000,
): Promise<{ ok: true; data?: T } | { ok: false; error: { code: string; message: string } }> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ ok: false, error: { code: "TIMEOUT", message: "The server did not respond." } });
    }, timeoutMs);
    socket.emit(name, payload, (response: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (
        typeof response === "object" &&
        response !== null &&
        "ok" in response &&
        (response as { ok: unknown }).ok === true
      ) {
        resolve(response as { ok: true; data?: T });
        return;
      }
      const error = (response as { error?: { code?: string; message?: string } } | null)?.error;
      resolve({
        ok: false,
        error: {
          code: error?.code ?? "INTERNAL_ERROR",
          message: error?.message ?? "Something went wrong.",
        },
      });
    });
  });
}
