import type { Ack, RoomSnapshot } from "@grouperer/protocol";
import { type Socket as ClientSocket, io as ioClient } from "socket.io-client";

export interface TestClient {
  readonly socket: ClientSocket;
  readonly connected: Promise<boolean>;
  readonly snapshots: RoomSnapshot[];
  nextSnapshot(
    predicate?: (snapshot: RoomSnapshot) => boolean,
    timeoutMs?: number,
  ): Promise<RoomSnapshot>;
  emitAck(event: string, payload: unknown, timeoutMs?: number): Promise<Ack>;
  waitForEvent<T = unknown>(event: string, timeoutMs?: number): Promise<T>;
  close(): void;
}

export async function issueSessionToken(url: string, origin: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: { Origin: origin },
  });
  if (response.status !== 204) throw new Error(`session endpoint returned ${response.status}`);
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = /grp_session=([^;]+)/.exec(setCookie);
  if (match?.[1] === undefined) throw new Error("missing session cookie");
  return match[1];
}

export function connectClient(url: string, origin: string, token: string): TestClient {
  const socket = ioClient(url, {
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
    timeout: 2000,
    extraHeaders: {
      Origin: origin,
      Cookie: `grp_session=${token}`,
    },
  });
  const snapshots: RoomSnapshot[] = [];
  const waiters = new Set<(snapshot: RoomSnapshot) => void>();
  let closed = false;

  socket.on("room:snapshot", (snapshot: RoomSnapshot) => {
    snapshots.push(snapshot);
    for (const waiter of [...waiters]) waiter(snapshot);
  });

  const connected = new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("connect_error", () => resolve(false));
  });

  function nextSnapshot(
    predicate: (snapshot: RoomSnapshot) => boolean = () => true,
    timeoutMs = 2000,
  ): Promise<RoomSnapshot> {
    return new Promise<RoomSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(handler);
        reject(new Error("timed out waiting for room:snapshot"));
      }, timeoutMs);
      const handler = (snapshot: RoomSnapshot): void => {
        if (!predicate(snapshot)) return;
        clearTimeout(timer);
        waiters.delete(handler);
        resolve(snapshot);
      };
      waiters.add(handler);
    });
  }

  function emitAck(event: string, payload: unknown, timeoutMs = 2000): Promise<Ack> {
    return new Promise<Ack>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timed out waiting for ack: ${event}`)),
        timeoutMs,
      );
      socket.emit(event, payload, (response: Ack) => {
        clearTimeout(timer);
        resolve(response);
      });
    });
  }

  function waitForEvent<T = unknown>(event: string, timeoutMs = 2000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timed out waiting for event: ${event}`)),
        timeoutMs,
      );
      socket.once(event, (...args: unknown[]) => {
        clearTimeout(timer);
        resolve(args[0] as T);
      });
    });
  }

  return {
    socket,
    connected,
    snapshots,
    nextSnapshot,
    emitAck,
    waitForEvent,
    close(): void {
      if (closed) return;
      closed = true;
      socket.close();
    },
  };
}
