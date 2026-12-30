import type { InputFrame } from "@grouperer/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AppHandle, InputGuard } from "../src/index.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

function inputFrame(seq: number): InputFrame {
  return {
    seq,
    moveX: 1,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    fire: false,
    dash: false,
    interact: false,
    viewTick: 0,
  };
}

interface TestApp {
  readonly handle: AppHandle;
  readonly url: string;
  readonly clients: TestClient[];
  readonly fake: ReturnType<typeof createTestClock>["fake"];
  client(token: string): Promise<TestClient>;
  dispose(): Promise<void>;
}

const apps: TestApp[] = [];

afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app !== undefined) await app.dispose();
  }
});

async function startApp(maxActiveRooms?: number): Promise<TestApp> {
  const testClock = createTestClock();
  const running = await startTestApp(
    testConfig({
      appOrigins: [ORIGIN],
      ...(maxActiveRooms !== undefined ? { maxActiveRooms } : {}),
    }),
    testClock.clock,
  );
  const clients: TestClient[] = [];
  const app: TestApp = {
    handle: running.handle,
    url: running.url,
    clients,
    fake: testClock.fake,
    async client(token: string): Promise<TestClient> {
      const client = connectClient(running.url, ORIGIN, token);
      clients.push(client);
      expect(await client.connected).toBe(true);
      return client;
    },
    async dispose(): Promise<void> {
      for (const client of clients) client.close();
      await running.handle.close();
    },
  };
  apps.push(app);
  return app;
}

describe("InputGuard unit (SEC-NET-02)", () => {
  it("allows burst 40, refills 35/s, tracks 60 violations in 10 s", () => {
    const guard = new InputGuard();
    for (let i = 0; i < 40; i += 1) {
      expect(guard.consumeToken("s", 1_000)).toBe(true);
    }
    expect(guard.consumeToken("s", 1_000)).toBe(false);
    for (let i = 0; i < 35; i += 1) {
      expect(guard.consumeToken("s", 2_000)).toBe(true);
    }
    expect(guard.consumeToken("s", 2_000)).toBe(false);

    for (let i = 0; i < 59; i += 1) {
      expect(guard.recordViolation("victim", 5_000 + i)).toBe(false);
    }
    expect(guard.recordViolation("victim", 5_100)).toBe(true);
    // Window elapsed: old violations expire.
    expect(guard.recordViolation("victim", 20_000)).toBe(false);
    guard.resetSession("s");
    guard.cleanup(120_000);
  });
});

describe("server security limits (F-039 / SEC-*)", () => {
  it("rate-limits non-input commands to 10/min per session (SEC-NET-02)", async () => {
    const app = await startApp();
    const token = await issueSessionToken(app.url, ORIGIN);
    const client = await app.client(token);
    for (let i = 0; i < 10; i += 1) {
      expect(await client.emitAck("room:leave", {})).toMatchObject({
        ok: false,
        error: { code: "NOT_IN_ROOM" },
      });
    }
    expect(await client.emitAck("room:leave", {})).toMatchObject({
      ok: false,
      error: { code: "RATE_LIMITED" },
    });
    app.fake.advance(60_000);
    expect(await client.emitAck("room:leave", {})).toMatchObject({
      ok: false,
      error: { code: "NOT_IN_ROOM" },
    });
  });

  it("drops over-rate inputs and disconnects after 60 violations (SEC-NET-02)", async () => {
    const app = await startApp();
    const token = await issueSessionToken(app.url, ORIGIN);
    const client = await app.client(token);
    const resolved = app.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("missing session");
    const playerId = resolved.session.id;

    const lobbySnap = client.nextSnapshot((s) => s.phase === "lobby");
    await client.emitAck("room:create", { name: "Abuser" });
    await lobbySnap;
    const mapSnap = client.nextSnapshot((s) => s.phase === "map");
    await client.emitAck("game:start", {});
    const map = await mapSnap;
    const vote = map.vote;
    if (vote === undefined) throw new Error("missing vote");
    const activeSnap = client.nextSnapshot((s) => s.roomMeta?.roomPhase === "active");
    await client.emitAck("vote:cast", { voteId: vote.id, option: vote.options[0]?.id ?? "" });
    app.fake.advance(2_000);
    await activeSnap;

    const disconnected = client.waitForEvent("disconnect", 3_000);
    for (let seq = 0; seq < 200; seq += 1) {
      client.socket.emit("input", inputFrame(seq));
    }
    await disconnected;
    expect(client.socket.connected).toBe(false);
    await vi.waitFor(() =>
      expect(app.handle.rooms.getRoomForSession(playerId)?.run.players[0]?.connected).toBe(false),
    );
  });

  it("rate-limits room create/join to 20/min per IP (SEC-DOS-01)", async () => {
    const app = await startApp();
    const tokens = await Promise.all(
      Array.from({ length: 21 }, () => issueSessionToken(app.url, ORIGIN)),
    );
    const clients: TestClient[] = [];
    for (const token of tokens) clients.push(await app.client(token));
    const creator = clients[0];
    if (creator === undefined) throw new Error("missing creator");
    const created = creator.nextSnapshot((s) => s.phase === "lobby");
    expect(await creator.emitAck("room:create", { name: "Host" })).toEqual({ ok: true });
    const code = (await created).room.code;
    for (let index = 1; index < 20; index += 1) {
      const response = await clients[index]?.emitAck("room:join", { code, name: `J${index}` });
      expect(response).not.toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    }
    const limited = await clients[20]?.emitAck("room:join", { code, name: "J20" });
    expect(limited).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });

  it("enforces the active-room cap (SEC-DOS-01)", async () => {
    const app = await startApp(1);
    const tokens = await Promise.all([
      issueSessionToken(app.url, ORIGIN),
      issueSessionToken(app.url, ORIGIN),
    ]);
    const first = await app.client(tokens[0] ?? "");
    const second = await app.client(tokens[1] ?? "");
    expect(await first.emitAck("room:create", { name: "First" })).toEqual({ ok: true });
    expect(await second.emitAck("room:create", { name: "Second" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_STATE" },
    });
  });

  it("maps invalid payloads to stable error codes and keeps transport caps (SEC-CSWSH-01)", async () => {
    const app = await startApp();
    const token = await issueSessionToken(app.url, ORIGIN);
    const client = await app.client(token);
    expect(
      await client.emitAck("room:create", { name: "<script>alert(1)</script>" }),
    ).toMatchObject({ ok: false, error: { code: "NAME_INVALID" } });
    expect(await client.emitAck("room:join", { code: "!!", name: "Ok" })).toMatchObject({
      ok: false,
      error: { code: "ROOM_NOT_FOUND" },
    });
    expect(await client.emitAck("lobby:kick", { playerId: "bad id" })).toMatchObject({
      ok: false,
      error: { code: "INVALID_OPTION" },
    });
    expect(await client.emitAck("game:start", 123)).toMatchObject({
      ok: false,
      error: { code: "INVALID_STATE" },
    });
    const ioOptions = (
      app.handle.io as unknown as {
        opts: {
          maxHttpBufferSize?: number;
          perMessageDeflate?: boolean;
          transports?: string[];
        };
      }
    ).opts;
    expect(ioOptions.maxHttpBufferSize).toBe(8192);
    expect(ioOptions.perMessageDeflate).toBe(false);
    expect(ioOptions.transports).toEqual(["websocket"]);
  });

  it("closes connections that exceed the 8 KB transport buffer (SEC-DOS-01)", async () => {
    const app = await startApp();
    const token = await issueSessionToken(app.url, ORIGIN);
    const client = await app.client(token);
    const closed = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 3_000);
      client.socket.once("disconnect", () => {
        clearTimeout(timer);
        resolve(true);
      });
    });
    client.socket.emit("room:create", { name: "x".repeat(20_000) });
    expect(await closed).toBe(true);
  });
});
