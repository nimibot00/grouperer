import { type Socket as ClientSocket, io as ioClient } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AppHandle,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type ServerClock,
} from "../src/index.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

interface ConnectResult {
  readonly ok: boolean;
  readonly message?: string | undefined;
  readonly code?: string | undefined;
}

interface TestSocket {
  readonly socket: ClientSocket;
  readonly result: Promise<ConnectResult>;
}

const clients: ClientSocket[] = [];
const apps: AppHandle[] = [];

afterEach(async () => {
  for (const socket of clients.splice(0)) socket.close();
  while (apps.length > 0) {
    const handle = apps.pop();
    if (handle !== undefined) await handle.close();
  }
});

function connect(
  url: string,
  options: { origin?: string; token?: string; transports?: string[] } = {},
): TestSocket {
  const headers: Record<string, string> = {};
  if (options.origin !== undefined) headers.Origin = options.origin;
  if (options.token !== undefined) {
    headers.Cookie = `${SESSION_COOKIE_NAME}=${options.token}`;
  }
  const socket = ioClient(url, {
    transports: options.transports ?? ["websocket"],
    reconnection: false,
    forceNew: true,
    timeout: 2000,
    extraHeaders: headers,
  });
  clients.push(socket);
  const result = new Promise<ConnectResult>((resolve) => {
    socket.once("connect", () => resolve({ ok: true }));
    socket.once("connect_error", (error: Error & { data?: { code?: string } }) => {
      resolve({ ok: false, message: error.message, code: error.data?.code });
    });
  });
  return { socket, result };
}

function waitForEvent<T = unknown>(
  socket: ClientSocket,
  event: string,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function boot(clock?: ServerClock) {
  const config = testConfig({ appOrigins: [ORIGIN] });
  const running = await startTestApp(config, clock);
  apps.push(running.handle);
  return running;
}

async function issueToken(url: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: { Origin: ORIGIN },
  });
  expect(response.status).toBe(204);
  const setCookie = response.headers.get("set-cookie") ?? "";
  const match = /grp_session=([^;]+)/.exec(setCookie);
  if (match?.[1] === undefined) throw new Error("missing session cookie");
  return match[1];
}

describe("Socket.IO session authentication", () => {
  it("accepts a valid session cookie from an allowed Origin", async () => {
    const { url } = await boot();
    const token = await issueToken(url);
    const { socket, result } = connect(url, { origin: ORIGIN, token });
    expect(await result).toEqual({ ok: true });
    expect(socket.connected).toBe(true);
  });

  it("rejects missing, unknown, and expired sessions with stable codes (SEC-AUTH-01)", async () => {
    const { fake, clock } = createTestClock();
    const { url } = await boot(clock);

    const missing = connect(url, { origin: ORIGIN });
    expect(await missing.result).toEqual({
      ok: false,
      message: "UNAUTHENTICATED",
      code: "UNAUTHENTICATED",
    });

    const unknown = connect(url, { origin: ORIGIN, token: "A".repeat(43) });
    expect(await unknown.result).toEqual({
      ok: false,
      message: "UNAUTHENTICATED",
      code: "UNAUTHENTICATED",
    });

    const token = await issueToken(url);
    fake.advance(SESSION_TTL_MS + 1);
    const expired = connect(url, { origin: ORIGIN, token });
    expect(await expired.result).toEqual({
      ok: false,
      message: "SESSION_EXPIRED",
      code: "SESSION_EXPIRED",
    });
  });

  it("rejects missing and foreign Origins on the handshake (SEC-CSWSH-01)", async () => {
    const { url } = await boot();
    const token = await issueToken(url);

    const foreign = connect(url, { origin: "http://evil.local", token });
    expect(await foreign.result).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });

    const missing = connect(url, { token });
    expect(await missing.result).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
  });

  it("rejects the polling transport (websocket-only)", async () => {
    const { url } = await boot();
    const token = await issueToken(url);
    const response = await fetch(`${url}/socket.io/?EIO=4&transport=polling&t=abc`, {
      headers: { Origin: ORIGIN, Cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    expect(response.status).not.toBe(200);
    const polling = connect(url, { origin: ORIGIN, token, transports: ["polling"] });
    expect(await polling.result).toMatchObject({ ok: false });
  });

  it("replaces an existing tab: event first, then disconnect after 100 ms (SEC-AUTH-01)", async () => {
    const { fake, clock } = createTestClock();
    const { url, handle } = await boot(clock);
    const token = await issueToken(url);

    const first = connect(url, { origin: ORIGIN, token });
    expect(await first.result).toEqual({ ok: true });

    const replaced = waitForEvent<Record<string, never>>(first.socket, "session:replaced");
    const disconnected = waitForEvent<string>(first.socket, "disconnect");
    const second = connect(url, { origin: ORIGIN, token });
    expect(await second.result).toEqual({ ok: true });

    await expect(replaced).resolves.toEqual({});
    expect(first.socket.connected).toBe(true);
    expect(handle.socketGateway.activeSessionCount).toBe(1);

    fake.advance(100);
    await expect(disconnected).resolves.toBe("io server disconnect");
    expect(first.socket.connected).toBe(false);
    expect(second.socket.connected).toBe(true);
    expect(handle.socketGateway.getActiveSocket(await sessionIdFor(handle, token))).toBeDefined();
  });

  it("rotating the session token rejects the old cookie on handshake", async () => {
    const { url } = await boot();
    const oldToken = await issueToken(url);
    const response = await fetch(`${url}/api/session`, {
      method: "POST",
      headers: { Origin: ORIGIN, Cookie: `${SESSION_COOKIE_NAME}=${oldToken}` },
    });
    expect(response.status).toBe(204);
    const newToken = /grp_session=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];
    expect(newToken).toBeDefined();
    if (newToken === undefined) return;

    const oldConnection = connect(url, { origin: ORIGIN, token: oldToken });
    expect(await oldConnection.result).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
    const newConnection = connect(url, { origin: ORIGIN, token: newToken });
    expect(await newConnection.result).toEqual({ ok: true });
  });

  it("allows a fresh connection after the previous socket disconnects normally", async () => {
    const { url, handle } = await boot();
    const token = await issueToken(url);
    const first = connect(url, { origin: ORIGIN, token });
    expect(await first.result).toEqual({ ok: true });
    const disconnected = waitForEvent(first.socket, "disconnect");
    first.socket.disconnect();
    await disconnected;
    await vi.waitFor(() => expect(handle.socketGateway.activeSessionCount).toBe(0));
    const second = connect(url, { origin: ORIGIN, token });
    expect(await second.result).toEqual({ ok: true });
  });
});

async function sessionIdFor(handle: AppHandle, token: string): Promise<string> {
  const resolved = handle.sessions.resolve(token);
  if (resolved.status !== "ok") throw new Error("session not resolved");
  return resolved.session.id;
}
