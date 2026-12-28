import type { InputFrame } from "@grouperer/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle, ServerClock } from "../src/index.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

function validInput(seq: number): InputFrame {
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

interface Harness {
  readonly handle: AppHandle;
  readonly url: string;
  readonly clients: TestClient[];
  client(token: string): Promise<TestClient>;
  dispose(): Promise<void>;
}

const activeHarnesses: Harness[] = [];

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const harness = activeHarnesses.pop();
    if (harness !== undefined) await harness.dispose();
  }
});

async function createHarness(clock?: ServerClock): Promise<Harness> {
  const running = await startTestApp(testConfig({ appOrigins: [ORIGIN] }), clock);
  const clients: TestClient[] = [];
  const harness: Harness = {
    handle: running.handle,
    url: running.url,
    clients,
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
  activeHarnesses.push(harness);
  return harness;
}

async function setupClients(count: number, clock?: ReturnType<typeof createTestClock>) {
  const testClock = clock ?? createTestClock();
  const harness = await createHarness(testClock.clock);
  const tokens = await Promise.all(
    Array.from({ length: count }, () => issueSessionToken(harness.url, ORIGIN)),
  );
  const playerIds = tokens.map((token) => {
    const resolved = harness.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("session did not resolve");
    return resolved.session.id;
  });
  const clients: TestClient[] = [];
  for (const token of tokens) clients.push(await harness.client(token));
  return {
    harness,
    handle: harness.handle,
    tokens,
    playerIds,
    clients,
    fake: testClock.fake,
  };
}

describe("Socket command router, acks and snapshots (F-036)", () => {
  it("runs create/join/start/map-vote/input through acks and broadcasts per-player snapshots", async () => {
    const { handle, clients, playerIds, fake } = await setupClients(2);
    const [alice, bob] = clients;
    if (alice === undefined || bob === undefined) throw new Error("missing clients");

    const aliceSnap = alice.nextSnapshot((s) => s.phase === "lobby");
    const createAck = await alice.emitAck("room:create", { name: "Alice" });
    expect(createAck).toEqual({ ok: true });
    const first = await aliceSnap;
    expect(first.room.hostId).toBe(playerIds[0]);
    expect(first.you.playerId).toBe(playerIds[0]);
    expect(first.players).toHaveLength(1);
    const code = first.room.code;

    const aliceJoinSnap = alice.nextSnapshot((s) => s.players.length === 2);
    const bobJoinSnap = bob.nextSnapshot((s) => s.players.length === 2);
    expect(await bob.emitAck("room:join", { code: code.toLowerCase(), name: "Bob" })).toEqual({
      ok: true,
    });
    expect((await aliceJoinSnap).players.map((p) => p.name)).toEqual(["Alice", "Bob"]);
    const bobFirst = await bobJoinSnap;
    expect(bobFirst.you.playerId).toBe(playerIds[1]);
    expect(bobFirst.players.find((p) => p.id === playerIds[1])?.symbol).toBe("triangle");

    expect(await bob.emitAck("room:join", { code, name: "Bob" })).toMatchObject({
      ok: false,
      error: { code: "ALREADY_IN_ROOM" },
    });
    expect(await alice.emitAck("room:create", { name: "Nope" })).toMatchObject({
      ok: false,
      error: { code: "ALREADY_IN_ROOM" },
    });
    expect(await bob.emitAck("game:start", 42)).toMatchObject({
      ok: false,
      error: { code: "INVALID_STATE" },
    });
    expect(await bob.emitAck("game:start", {})).toMatchObject({
      ok: false,
      error: { code: "NOT_HOST" },
    });
    expect(await alice.emitAck("map:enter", {})).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });
    expect(await alice.emitAck("game:rematch", {})).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });
    const mapSnap = alice.nextSnapshot((s) => s.phase === "map");
    expect(await alice.emitAck("game:start", {})).toEqual({ ok: true });
    const mapView = await mapSnap;
    expect(await alice.emitAck("room:leave", {})).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });
    expect(mapView.vote).toBeDefined();
    const vote = mapView.vote;
    if (vote === undefined) throw new Error("missing map vote");
    const option = vote.options[0]?.id;
    if (option === undefined) throw new Error("missing option");

    expect(
      await bob.emitAck("vote:cast", { voteId: vote.id, option: "NOT_AN_OPTION" }),
    ).toMatchObject({ ok: false, error: { code: "INVALID_OPTION" } });

    const hostVoteSnap = alice.nextSnapshot((s) => s.vote?.votes[playerIds[0] ?? ""] === option);
    expect(await alice.emitAck("vote:cast", { voteId: vote.id, option })).toEqual({ ok: true });
    expect((await hostVoteSnap).phase).toBe("map");

    const bobRoomSnap = bob.nextSnapshot((s) => s.phase === "room");
    const aliceRoomSnap = alice.nextSnapshot((s) => s.phase === "room");
    expect(await bob.emitAck("vote:cast", { voteId: vote.id, option })).toEqual({ ok: true });
    const roomSnap = await bobRoomSnap;
    expect(roomSnap.roomMeta?.roomPhase).toBe("intro");
    expect(roomSnap.roomScene).toBeDefined();
    expect(roomSnap.map?.current).toBe(option);
    const aliceRoom = await aliceRoomSnap;
    expect(aliceRoom.phase).toBe("room");
    expect(handle.rooms.getRoomForSession(playerIds[0] ?? "")?.runner).not.toBeNull();

    // Inputs during intro are ignored; after the 40-tick intro the runner accepts them.
    alice.socket.emit("input", validInput(0));
    expect(handle.rooms.inputAckFor(playerIds[0] ?? "")).toBe(-1);
    const activeSnap = alice.nextSnapshot((s) => s.roomMeta?.roomPhase === "active");
    fake.advance(2000);
    await activeSnap;
    alice.socket.emit("input", validInput(0));
    await vi.waitFor(() => expect(handle.rooms.pendingInputCount(playerIds[0] ?? "")).toBe(1));
    fake.advance(50);
    expect(handle.rooms.inputAckFor(playerIds[0] ?? "")).toBe(0);
    // Invalid fire-and-forget frames are ignored without closing the socket.
    alice.socket.emit("input", { seq: "bad" });
    expect(alice.socket.connected).toBe(true);
  });

  it("kicks with a notice snapshot, removes membership, and supports leave/host migration", async () => {
    const { clients, playerIds } = await setupClients(3);
    const [alice, bob, cara] = clients;
    if (alice === undefined || bob === undefined || cara === undefined) {
      throw new Error("missing clients");
    }
    const createdSnap = alice.nextSnapshot((s) => s.phase === "lobby");
    await alice.emitAck("room:create", { name: "Alice" });
    const code = (await createdSnap).room.code;
    await bob.emitAck("room:join", { code, name: "Bob" });
    await cara.emitAck("room:join", { code, name: "Cara" });

    const bobNotice = bob.nextSnapshot((s) => s.notice?.code === "kicked");
    const aliceAfterKick = alice.nextSnapshot(
      (s) => s.players.length === 2 && s.players.every((p) => p.name !== "Bob"),
    );
    expect(await alice.emitAck("lobby:kick", { playerId: playerIds[1] ?? "" })).toEqual({
      ok: true,
    });
    expect((await bobNotice).notice).toMatchObject({ code: "kicked" });
    expect((await aliceAfterKick).players.map((p) => p.name)).toEqual(["Alice", "Cara"]);
    expect(await bob.emitAck("game:start", {})).toMatchObject({
      ok: false,
      error: { code: "NOT_IN_ROOM" },
    });

    const bobRoomSnap = bob.nextSnapshot((s) => s.phase === "lobby");
    expect(await bob.emitAck("room:create", { name: "Bob" })).toEqual({ ok: true });
    const bobRoom = await bobRoomSnap;
    expect(bobRoom.room.code).not.toBe(code);

    // Host leaves the original room -> Cara becomes host.
    const caraHostSnap = cara.nextSnapshot((s) => s.room.hostId === playerIds[2]);
    expect(await alice.emitAck("room:leave", {})).toEqual({ ok: true });
    expect((await caraHostSnap).players.map((p) => p.name)).toEqual(["Cara"]);
  });

  it("broadcasts abandon notices to connected players and stops the room runner", async () => {
    const { handle, clients, playerIds, fake } = await setupClients(2);
    const [alice, bob] = clients;
    if (alice === undefined || bob === undefined) throw new Error("missing clients");
    const createdSnap = alice.nextSnapshot((s) => s.phase === "lobby");
    await alice.emitAck("room:create", { name: "Alice" });
    const snap = await createdSnap;
    await bob.emitAck("room:join", { code: snap.room.code, name: "Bob" });
    const mapSnap = alice.nextSnapshot((s) => s.phase === "map");
    await alice.emitAck("game:start", {});
    const map = await mapSnap;
    const vote = map.vote;
    const option = vote?.options[0]?.id;
    if (vote === null || vote === undefined || option === undefined) throw new Error("no vote");
    await alice.emitAck("vote:cast", { voteId: vote.id, option });
    const bobRoomSnap = bob.nextSnapshot((s) => s.phase === "room");
    await bob.emitAck("vote:cast", { voteId: vote.id, option });
    await bobRoomSnap;
    expect(handle.rooms.getRoomForSession(playerIds[0] ?? "")?.runner).not.toBeNull();

    expect(await bob.emitAck("run:abandon", {})).toMatchObject({
      ok: false,
      error: { code: "NOT_HOST" },
    });
    const bobAbandon = bob.nextSnapshot((s) => s.notice?.code === "abandoned");
    const aliceAbandon = alice.nextSnapshot((s) => s.notice?.code === "abandoned");
    expect(await alice.emitAck("run:abandon", {})).toEqual({ ok: true });
    const bobLobby = await bobAbandon;
    const aliceLobby = await aliceAbandon;
    expect(bobLobby.phase).toBe("lobby");
    expect(aliceLobby.phase).toBe("lobby");
    expect(bobLobby.run).toBeUndefined();
    expect(bobLobby.map).toBeUndefined();
    expect(handle.rooms.getRoomForSession(playerIds[0] ?? "")?.runner).toBeNull();
    // Lobby abandon is rejected.
    expect(await alice.emitAck("run:abandon", {})).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });
    fake.advance(1000);
  });

  it("rejects commands from a replaced tab with SESSION_REPLACED", async () => {
    const { harness } = await setupClients(0);
    const token = await issueSessionToken(harness.url, ORIGIN);
    const oldTab = await harness.client(token);
    const oldSnap = oldTab.nextSnapshot((s) => s.phase === "lobby");
    expect(await oldTab.emitAck("room:create", { name: "Alice" })).toEqual({ ok: true });
    const oldCreated = await oldSnap;
    expect(oldCreated.phase).toBe("lobby");

    const replacedEvent = oldTab.waitForEvent("session:replaced");
    const newTab = await harness.client(token);
    await vi.waitFor(() => expect(newTab.snapshots.length).toBeGreaterThan(0));
    expect(newTab.snapshots.at(-1)?.you.playerId).toBe(oldCreated.you.playerId);
    await replacedEvent;
    expect(await oldTab.emitAck("room:leave", {})).toMatchObject({
      ok: false,
      error: { code: "SESSION_REPLACED" },
    });
    expect(newTab.socket.connected).toBe(true);
  });

  it("broadcasts connection changes, host migration, and reconnect epochs", async () => {
    const { harness, handle, clients, tokens, playerIds } = await setupClients(2);
    const [alice, bob] = clients;
    if (alice === undefined || bob === undefined) throw new Error("missing clients");
    const createdSnap = alice.nextSnapshot((s) => s.phase === "lobby");
    await alice.emitAck("room:create", { name: "Alice" });
    const created = await createdSnap;
    await bob.emitAck("room:join", { code: created.room.code, name: "Bob" });
    await vi.waitFor(() => expect(alice.snapshots.at(-1)?.players.length).toBe(2));

    const bobOffline = alice.nextSnapshot(
      (s) => s.players.find((p) => p.id === playerIds[1])?.connected === false,
    );
    bob.close();
    await bobOffline;

    const bobReconnected = alice.nextSnapshot(
      (s) => s.players.find((p) => p.id === playerIds[1])?.connected === true,
    );
    const bobAgain = await harness.client(tokens[1] ?? "");
    const reconnectedSnap = await bobReconnected;
    expect(reconnectedSnap.players.find((p) => p.id === playerIds[1])?.connected).toBe(true);
    expect(reconnectedSnap.room.hostId).toBe(playerIds[0]);
    expect(handle.rooms.getRoomForSession(playerIds[1] ?? "")?.run.inputEpoch).toBe(1);

    const hostGone = bobAgain.nextSnapshot((s) => s.room.hostId === playerIds[1]);
    alice.close();
    const migrated = await hostGone;
    expect(migrated.players.find((p) => p.id === playerIds[1])?.isHost).toBe(true);

    const aliceBack = bobAgain.nextSnapshot(
      (s) => s.players.find((p) => p.id === playerIds[0])?.connected === true,
    );
    await harness.client(tokens[0] ?? "");
    const aliceBackSnap = await aliceBack;
    expect(aliceBackSnap.room.hostId).toBe(playerIds[1]);
  });

  it("guards all command handlers and ack shapes for a non-member", async () => {
    const { clients } = await setupClients(1);
    const [client] = clients;
    if (client === undefined) throw new Error("missing client");
    for (const [event, payload] of [
      ["room:leave", {}],
      ["game:start", {}],
      ["vote:cast", { voteId: "map:L1", option: "n1" }],
      ["map:enter", {}],
      ["run:abandon", {}],
      ["game:rematch", {}],
      ["game:toLobby", {}],
      ["lobby:kick", { playerId: "someone" }],
    ] as const) {
      expect(await client.emitAck(event, payload)).toMatchObject({
        ok: false,
        error: { code: "NOT_IN_ROOM" },
      });
    }
  });
});
