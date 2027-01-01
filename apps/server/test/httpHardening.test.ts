import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type AppHandle, createApp } from "../src/index.js";
import { createTestClock, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

const handles: AppHandle[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  while (handles.length > 0) {
    const handle = handles.pop();
    if (handle !== undefined) await handle.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  }
});

function makeDist(): string {
  const dir = mkdtempSync(join(tmpdir(), "grouperer-web-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><div id=root>Grouperer</div>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log('game');");
  return dir;
}

describe("static SPA, health, headers and shutdown (F-040)", () => {
  it("serves /healthz minimally with security headers and no auth/cookies", async () => {
    const { clock } = createTestClock();
    const handle = createApp({
      config: testConfig({ appOrigins: [ORIGIN] }),
      clock: clock,
      logger: false,
      staticDir: null,
    });
    handles.push(handle);
    const response = await handle.app.inject({ method: "GET", url: "/healthz" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(response.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(response.headers["content-security-policy"]).toContain("object-src 'none'");
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(response.headers["content-security-policy"]).toContain("ws://test.local");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.headers["permissions-policy"]).toContain("camera=()");
    expect(response.headers["x-frame-options"]).toBe("DENY");
    expect(response.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(response.headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(response.headers["strict-transport-security"]).toContain("max-age=31536000");
  });

  it("omits HSTS in development and uses wss connect-src for https origins", async () => {
    const dev = createApp({
      config: testConfig({ nodeEnv: "development", appOrigins: ["https://app.example.com"] }),
      logger: false,
      clock: createTestClock().clock,
      staticDir: null,
    });
    handles.push(dev);
    const response = await dev.app.inject({ method: "GET", url: "/healthz" });
    expect(response.headers["strict-transport-security"]).toBeUndefined();
    expect(response.headers["content-security-policy"]).toContain("wss://app.example.com");
  });

  it("serves built assets and SPA fallback without rewriting API/socket/asset misses", async () => {
    const dir = makeDist();
    const handle = createApp({
      config: testConfig({ appOrigins: [ORIGIN] }),
      logger: false,
      clock: createTestClock().clock,
      staticDir: dir,
    });
    handles.push(handle);

    const root = await handle.app.inject({
      method: "GET",
      url: "/",
      headers: { accept: "text/html" },
    });
    expect(root.statusCode).toBe(200);
    expect(root.headers["content-type"]).toContain("text/html");
    expect(root.body).toContain("id=root");
    expect(root.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(root.headers["cache-control"]).toBe("no-cache");

    const asset = await handle.app.inject({ method: "GET", url: "/assets/app.js" });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers["content-type"]).toContain("javascript");
    expect(asset.body).toContain("console.log");
    expect(asset.headers["x-content-type-options"]).toBe("nosniff");
    expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");

    const clientRoute = await handle.app.inject({
      method: "GET",
      url: "/r/ABCDEF",
      headers: { accept: "text/html" },
    });
    expect(clientRoute.statusCode).toBe(200);
    expect(clientRoute.body).toContain("id=root");
    expect(clientRoute.headers["cache-control"]).toBe("no-cache");

    const missingAsset = await handle.app.inject({
      method: "GET",
      url: "/assets/missing.js",
      headers: { accept: "application/javascript" },
    });
    expect(missingAsset.statusCode).toBe(404);
    expect(missingAsset.body).not.toContain("id=root");

    const apiMiss = await handle.app.inject({
      method: "GET",
      url: "/api/nope",
      headers: { accept: "text/html" },
    });
    expect(apiMiss.statusCode).toBe(404);
    expect(apiMiss.json()).toMatchObject({ ok: false, error: { code: "NOTHING_TO_DO" } });
    expect(apiMiss.headers["content-security-policy"]).toBeTruthy();
  });

  it("serves API-only when static dir is missing", async () => {
    const handle = createApp({
      config: testConfig({ appOrigins: [ORIGIN] }),
      logger: false,
      clock: createTestClock().clock,
      staticDir: join(tmpdir(), "grouperer-does-not-exist-xyz"),
    });
    handles.push(handle);
    const response = await handle.app.inject({
      method: "GET",
      url: "/",
      headers: { accept: "text/html" },
    });
    expect(response.statusCode).toBe(404);
    expect((await handle.app.inject({ method: "GET", url: "/healthz" })).statusCode).toBe(200);
  });

  it("disposes runners and sockets on graceful shutdown", async () => {
    const { clock, fake } = createTestClock();
    const handle = createApp({
      config: testConfig({ appOrigins: [ORIGIN] }),
      clock,
      logger: false,
      staticDir: null,
    });
    handles.push(handle);
    await handle.app.listen({ port: 0, host: "127.0.0.1" });
    const address = handle.app.server.address();
    if (address === null || typeof address === "string") throw new Error("no port");
    const url = `http://127.0.0.1:${address.port}`;
    const sessionResponse = await fetch(`${url}/api/session`, {
      method: "POST",
      headers: { Origin: ORIGIN },
    });
    const cookie = sessionResponse.headers.get("set-cookie") ?? "";
    const token = /grp_session=([^;]+)/.exec(cookie)?.[1] ?? "";
    const { io } = await import("socket.io-client");
    const client = io(url, {
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: { Origin: ORIGIN, Cookie: `grp_session=${token}` },
    });
    await new Promise<void>((resolve) => client.once("connect", () => resolve()));
    const created = await new Promise<{ ok: boolean }>((resolve) =>
      client.emit("room:create", { name: "Alice" }, resolve),
    );
    expect(created.ok).toBe(true);
    const room = handle.rooms.getRoomForSession(
      (handle.sessions.resolve(token) as { status: "ok"; session: { id: string } }).session.id,
    );
    if (room === undefined) throw new Error("missing room");
    const started = await new Promise<{ ok: boolean }>((resolve) =>
      client.emit("game:start", {}, resolve),
    );
    expect(started.ok).toBe(true);
    const map = room.run.vote;
    if (map === null || map === undefined) throw new Error("missing vote");
    const entered = await new Promise<{ ok: boolean; error?: unknown }>((resolve) =>
      client.emit("vote:cast", { voteId: map.id, option: map.options[0] ?? "" }, resolve),
    );
    expect(entered).toEqual({ ok: true });
    expect(room.runner?.running).toBe(true);
    fake.advance(50);
    const runner = room.runner;
    const disconnected = new Promise<void>((resolve) => client.once("disconnect", () => resolve()));
    await handle.close();
    expect(runner?.running).toBe(false);
    await disconnected;
    expect(client.connected).toBe(false);
    client.close();
  });
});
