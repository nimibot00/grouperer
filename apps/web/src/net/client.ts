import type { Socket } from "socket.io-client";
import { ensureSession } from "../lib/session.js";
import { attachSocketBridge, createGameSocket, type SocketLike, sendCommand } from "./socket.js";
import type { NetStore } from "./store.js";

let activeSocket: Socket | null = null;
let detachBridge: (() => void) | null = null;

export function getActiveSocket(): Socket | null {
  return activeSocket;
}

/** Ensure a session cookie exists, then connect the Socket.IO client to our origin. */
export async function connectGameSocket(
  store: NetStore,
  options: { readonly url?: string; readonly createSocket?: () => Socket } = {},
): Promise<Socket> {
  await ensureSession();
  if (activeSocket !== null) return activeSocket;
  store.setConnection({ status: "connecting" });
  const socket = options.createSocket ? options.createSocket() : createGameSocket(options.url);
  activeSocket = socket;
  detachBridge = attachSocketBridge(socket as unknown as SocketLike, store, {
    onDisconnect(_reason, current) {
      if (current.getState().connection.status !== "replaced") {
        current.setConnection({ status: "reconnecting" });
      }
    },
  });
  socket.connect();
  return socket;
}

export function disconnectGameSocket(): void {
  detachBridge?.();
  detachBridge = null;
  if (activeSocket !== null) {
    activeSocket.disconnect();
    activeSocket = null;
  }
}

export function sendInputFrame(frame: unknown): void {
  const socket = activeSocket;
  if (socket === null || !socket.connected) return;
  socket.emit("input", frame);
}

export async function emitCommand<T = undefined>(
  name: string,
  payload: unknown = {},
): Promise<{ ok: true; data?: T } | { ok: false; error: { code: string; message: string } }> {
  const socket = activeSocket;
  if (socket === null || !socket.connected) {
    return { ok: false, error: { code: "DISCONNECTED", message: "Not connected to the server." } };
  }
  return sendCommand<T>(socket as unknown as SocketLike, name, payload);
}
