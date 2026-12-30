import type { Ack, GameEvents, GameFrame, RoomSnapshot } from "@grouperer/protocol";
import { type Socket as ClientSocket, io as ioClient } from "socket.io-client";

export interface TestClient {
  readonly socket: ClientSocket;
  readonly connected: Promise<boolean>;
  readonly snapshots: RoomSnapshot[];
  readonly frames: GameFrame[];
  readonly events: GameEvents[];
  readonly timeline: Array<"snapshot" | "frame" | "events">;
  nextSnapshot(
    predicate?: (snapshot: RoomSnapshot) => boolean,
    timeoutMs?: number,
  ): Promise<RoomSnapshot>;
  nextFrame(predicate?: (frame: GameFrame) => boolean, timeoutMs?: number): Promise<GameFrame>;
  nextEvents(predicate?: (batch: GameEvents) => boolean, timeoutMs?: number): Promise<GameEvents>;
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
  const frames: GameFrame[] = [];
  const events: GameEvents[] = [];
  const timeline: Array<"snapshot" | "frame" | "events"> = [];
  const snapshotWaiters = new Set<(snapshot: RoomSnapshot) => void>();
  const frameWaiters = new Set<(frame: GameFrame) => void>();
  const eventWaiters = new Set<(batch: GameEvents) => void>();
  let closed = false;

  socket.on("room:snapshot", (snapshot: RoomSnapshot) => {
    snapshots.push(snapshot);
    timeline.push("snapshot");
    for (const waiter of [...snapshotWaiters]) waiter(snapshot);
  });
  socket.on("game:frame", (frame: GameFrame) => {
    frames.push(frame);
    timeline.push("frame");
    for (const waiter of [...frameWaiters]) waiter(frame);
  });
  socket.on("game:events", (batch: GameEvents) => {
    events.push(batch);
    timeline.push("events");
    for (const waiter of [...eventWaiters]) waiter(batch);
  });

  const connected = new Promise<boolean>((resolve) => {
    socket.once("connect", () => resolve(true));
    socket.once("connect_error", () => resolve(false));
  });

  function waitForNext<T>(
    set: Set<(value: T) => void>,
    predicate: (value: T) => boolean,
    timeoutMs: number,
    label: string,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        set.delete(handler);
        reject(new Error(`timed out waiting for ${label}`));
      }, timeoutMs);
      const handler = (value: T): void => {
        if (!predicate(value)) return;
        clearTimeout(timer);
        set.delete(handler);
        resolve(value);
      };
      set.add(handler);
    });
  }

  function nextSnapshot(
    predicate: (snapshot: RoomSnapshot) => boolean = () => true,
    timeoutMs = 2000,
  ): Promise<RoomSnapshot> {
    return waitForNext(snapshotWaiters, predicate, timeoutMs, "room:snapshot");
  }

  function nextFrame(
    predicate: (frame: GameFrame) => boolean = () => true,
    timeoutMs = 2000,
  ): Promise<GameFrame> {
    return waitForNext(frameWaiters, predicate, timeoutMs, "game:frame");
  }

  function nextEvents(
    predicate: (batch: GameEvents) => boolean = () => true,
    timeoutMs = 2000,
  ): Promise<GameEvents> {
    return waitForNext(eventWaiters, predicate, timeoutMs, "game:events");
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
    frames,
    events,
    timeline,
    nextSnapshot,
    nextFrame,
    nextEvents,
    emitAck,
    waitForEvent,
    close(): void {
      if (closed) return;
      closed = true;
      socket.close();
    },
  };
}
