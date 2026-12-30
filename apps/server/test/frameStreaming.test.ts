import type { GameFrame, InputFrame } from "@grouperer/protocol";
import { GameEventsSchema, GameFrameSchema } from "@grouperer/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle, ServerClock } from "../src/index.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

function inputFrame(seq: number, overrides: Partial<InputFrame> = {}): InputFrame {
  return {
    seq,
    moveX: 0,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    fire: false,
    dash: false,
    interact: false,
    viewTick: 0,
    ...overrides,
  };
}

function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface Harness {
  readonly handle: AppHandle;
  readonly url: string;
  readonly clients: TestClient[];
  readonly clock: ReturnType<typeof createTestClock>;
  client(token: string): Promise<TestClient>;
  dispose(): Promise<void>;
}

const harnesses: Harness[] = [];

afterEach(async () => {
  while (harnesses.length > 0) {
    const harness = harnesses.pop();
    if (harness !== undefined) await harness.dispose();
  }
});

async function makeHarness(clock?: ServerClock): Promise<Harness> {
  const testClock = createTestClock();
  const running = await startTestApp(
    testConfig({ appOrigins: [ORIGIN] }),
    clock ?? testClock.clock,
  );
  const clients: TestClient[] = [];
  const harness: Harness = {
    handle: running.handle,
    url: running.url,
    clients,
    clock: testClock,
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
  harnesses.push(harness);
  return harness;
}

async function enterRoom(
  harness: Harness,
  count: number,
): Promise<{
  readonly clients: TestClient[];
  readonly tokens: string[];
  readonly playerIds: string[];
  readonly fake: ReturnType<typeof createTestClock>["fake"];
}> {
  const tokens = await Promise.all(
    Array.from({ length: count }, () => issueSessionToken(harness.url, ORIGIN)),
  );
  const playerIds = tokens.map((token) => {
    const resolved = harness.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("session did not resolve");
    return resolved.session.id;
  });
  const clients: TestClient[] = [];
  let roomCode = "";
  for (let index = 0; index < count; index += 1) {
    const client = await harness.client(tokens[index] ?? "");
    clients.push(client);
    if (index === 0) {
      const snap = client.nextSnapshot((s) => s.phase === "lobby");
      expect(await client.emitAck("room:create", { name: `P${index}` })).toEqual({ ok: true });
      roomCode = (await snap).room.code;
    } else {
      expect(await client.emitAck("room:join", { code: roomCode, name: `P${index}` })).toEqual({
        ok: true,
      });
    }
  }
  const alice = clients[0];
  if (alice === undefined) throw new Error("missing client");
  const mapSnap = alice.nextSnapshot((s) => s.phase === "map");
  expect(await alice.emitAck("game:start", {})).toEqual({ ok: true });
  const map = await mapSnap;
  const vote = map.vote;
  const option = vote?.options[0]?.id;
  if (vote === null || vote === undefined || option === undefined) throw new Error("missing vote");
  const roomSnaps = clients.map((client) => client.nextSnapshot((s) => s.phase === "room", 5000));
  for (const client of clients) {
    expect(await client.emitAck("vote:cast", { voteId: vote.id, option })).toEqual({ ok: true });
  }
  for (const snap of roomSnaps) await snap;
  return { clients, tokens, playerIds, fake: harness.clock.fake };
}

/**
 * Advance 50 ms ticks until each client has a matching new frame. Volatile frames may be
 * dropped by the transport (C7), so tests tolerate gaps and wait for the next complete frame.
 */
async function advanceUntilFrames(
  clients: readonly TestClient[],
  fake: ReturnType<typeof createTestClock>["fake"],
  predicate: (frame: GameFrame, clientIndex: number) => boolean,
  maxTicks = 80,
): Promise<GameFrame[]> {
  const base = clients.map((client) => client.frames.length);
  for (let tick = 0; tick < maxTicks; tick += 1) {
    const found = clients.map((client, index) =>
      client.frames
        .slice(base[index] ?? 0)
        .reverse()
        .find((frame) => predicate(frame, index)),
    );
    if (found.every((frame) => frame !== undefined)) {
      return found as GameFrame[];
    }
    await yieldEventLoop();
    fake.advance(50);
    await yieldEventLoop();
  }
  throw new Error("no matching game:frame delivered");
}

async function advanceToActive(
  clients: readonly TestClient[],
  fake: ReturnType<typeof createTestClock>["fake"],
): Promise<GameFrame[]> {
  return advanceUntilFrames(clients, fake, (frame) => frame.s === "active", 120);
}

describe("frame/event streaming and reconnect sync (F-037)", () => {
  it("streams complete frames with intro→active epoch bump and applied input acks", async () => {
    const harness = await makeHarness();
    const { clients, playerIds, fake } = await enterRoom(harness, 1);
    const alice = clients[0];
    if (alice === undefined) throw new Error("missing client");
    const playerId = playerIds[0] ?? "";

    const [introFrame] = await advanceUntilFrames(
      [alice],
      fake,
      (frame) => frame.s === "intro" && frame.t === 1,
    );
    if (introFrame === undefined) throw new Error("missing intro frame");
    expect(GameFrameSchema.safeParse(introFrame).success).toBe(true);
    expect(introFrame.e).toBe(1);
    expect(introFrame.a).toBe(-1);
    expect(introFrame.p).toHaveLength(1);
    expect(introFrame.p[0]?.[0]).toBe(1);
    expect(JSON.stringify(introFrame).length).toBeLessThanOrEqual(6144);

    const [activeFrame] = await advanceUntilFrames(
      [alice],
      fake,
      (frame) => frame.s === "active",
      120,
    );
    if (activeFrame === undefined) throw new Error("missing active frame");
    expect(activeFrame.e).toBe(2);
    expect(activeFrame.a).toBe(-1);
    expect(GameFrameSchema.safeParse(activeFrame).success).toBe(true);

    alice.socket.emit("input", inputFrame(0));
    await vi.waitFor(() => expect(harness.handle.rooms.pendingInputCount(playerId)).toBe(1));
    expect(harness.handle.rooms.inputAckFor(playerId)).toBe(-1);
    const [ackedFrame] = await advanceUntilFrames([alice], fake, (frame) => frame.a === 0);
    if (ackedFrame === undefined) throw new Error("missing acked frame");
    expect(ackedFrame.a).toBe(0);
    expect(ackedFrame.s).toBe("active");

    // Every frame is a complete snapshot; consecutive received frames include full tuples.
    const all = alice.frames.slice(-3);
    expect(all.every((frame) => GameFrameSchema.safeParse(frame).success)).toBe(true);
    expect(all.every((frame) => frame.p.length === 1 && frame.o.k !== undefined)).toBe(true);
  });

  it("emits reliable event batches aligned to the same tick/epoch as frames", async () => {
    const harness = await makeHarness();
    const { clients, playerIds, fake } = await enterRoom(harness, 1);
    const alice = clients[0];
    if (alice === undefined) throw new Error("missing client");
    const playerId = playerIds[0] ?? "";

    await advanceToActive([alice], fake);

    alice.socket.emit("input", inputFrame(0, { fire: true }));
    await vi.waitFor(() => expect(harness.handle.rooms.pendingInputCount(playerId)).toBe(1));
    const batchPromise = alice.nextEvents();
    const [frame] = await advanceUntilFrames([alice], fake, (candidate) => candidate.a === 0);
    const batch = await batchPromise;
    if (frame === undefined) throw new Error("missing frame");
    expect(GameEventsSchema.safeParse(batch).success).toBe(true);
    expect(batch.e).toBe(frame.e);
    expect(batch.t).toBeLessThanOrEqual(frame.t);
    expect(batch.ev.length).toBeGreaterThan(0);
    expect(batch.ev.length).toBeLessThanOrEqual(128);
    expect(batch.ev.some((tuple) => tuple[0] === "beam")).toBe(true);
  });

  it("sends per-player frames with recipient-specific acks", async () => {
    const harness = await makeHarness();
    const { clients, playerIds, fake } = await enterRoom(harness, 2);
    const [alice, bob] = clients;
    if (alice === undefined || bob === undefined) throw new Error("missing clients");
    await advanceToActive([alice, bob], fake);

    alice.socket.emit("input", inputFrame(0));
    await vi.waitFor(() =>
      expect(harness.handle.rooms.pendingInputCount(playerIds[0] ?? "")).toBe(1),
    );
    const [aliceFrame] = await advanceUntilFrames(
      [alice],
      fake,
      (frame) => frame.s === "active" && frame.a === 0,
    );
    const [bobFrame] = await advanceUntilFrames(
      [bob],
      fake,
      (frame) => frame.s === "active" && frame.a === -1,
      2,
    );
    if (aliceFrame === undefined || bobFrame === undefined) throw new Error("missing frames");
    expect(aliceFrame.a).toBe(0);
    expect(bobFrame.a).toBe(-1);
    expect(aliceFrame.p).toHaveLength(2);
    expect(bobFrame.p).toHaveLength(2);

    alice.socket.emit("input", inputFrame(1));
    bob.socket.emit("input", inputFrame(0));
    await vi.waitFor(() => {
      expect(harness.handle.rooms.pendingInputCount(playerIds[0] ?? "")).toBe(1);
      expect(harness.handle.rooms.pendingInputCount(playerIds[1] ?? "")).toBe(1);
    });
    const [aliceNext] = await advanceUntilFrames([alice], fake, (frame) => frame.a === 1);
    const [bobNext] = await advanceUntilFrames([bob], fake, (frame) => frame.a === 0);
    expect(aliceNext?.a).toBe(1);
    expect(bobNext?.a).toBe(0);
  });

  it("keeps simulating while offline and sends snapshot then latest frame on reconnect", async () => {
    const harness = await makeHarness();
    const { clients, tokens, playerIds, fake } = await enterRoom(harness, 1);
    const alice = clients[0];
    if (alice === undefined) throw new Error("missing client");
    const playerId = playerIds[0] ?? "";

    const [before] = await advanceToActive([alice], fake);
    if (before === undefined) throw new Error("missing active frame");
    expect(before.e).toBe(2);

    alice.close();
    await vi.waitFor(() => {
      const room = harness.handle.rooms.getRoomForSession(playerId);
      expect(room?.run.players[0]?.connected).toBe(false);
    });
    // Runner keeps simulating while the player is offline (stalled/dropped frames).
    fake.advance(200);
    const roomWhileOffline = harness.handle.rooms.getRoomForSession(playerId);
    expect(roomWhileOffline?.run.currentRoom?.roomState.tick).toBeGreaterThan(before.t);

    const newClient = await harness.client(tokens[0] ?? "");
    await vi.waitFor(() => {
      expect(newClient.snapshots.length).toBeGreaterThan(0);
      expect(newClient.frames.length).toBeGreaterThan(0);
    });
    const snapshotIndex = newClient.timeline.indexOf("snapshot");
    const frameIndex = newClient.timeline.indexOf("frame");
    expect(snapshotIndex).toBeGreaterThanOrEqual(0);
    expect(frameIndex).toBeGreaterThan(snapshotIndex);
    const latest = newClient.frames.at(-1);
    if (latest === undefined) throw new Error("missing frame");
    expect(GameFrameSchema.safeParse(latest).success).toBe(true);
    expect(latest.e).toBe(before.e + 1);
    expect(latest.a).toBe(-1);
    expect(latest.s).toBe("active");
    expect(latest.t).toBeGreaterThanOrEqual(before.t);
    expect(latest.p[0]?.[7]).toBe(0);

    const [nextLive] = await advanceUntilFrames(
      [newClient],
      fake,
      (frame) => frame.e === latest.e && frame.t > latest.t,
    );
    expect(nextLive?.e).toBe(latest.e);
  });
});
