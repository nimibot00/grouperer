import { computeResults } from "@grouperer/game";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle } from "../src/index.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

interface Harness {
  readonly handle: AppHandle;
  readonly url: string;
  readonly clients: TestClient[];
  readonly fake: ReturnType<typeof createTestClock>["fake"];
  client(token: string): Promise<TestClient>;
  dispose(): Promise<void>;
}

const active: Harness[] = [];

afterEach(async () => {
  while (active.length > 0) {
    const harness = active.pop();
    if (harness !== undefined) await harness.dispose();
  }
});

async function makeHarness(): Promise<Harness> {
  const testClock = createTestClock();
  const running = await startTestApp(testConfig({ appOrigins: [ORIGIN] }), testClock.clock);
  const clients: TestClient[] = [];
  const harness: Harness = {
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
  active.push(harness);
  return harness;
}

async function setupRoom(count: number) {
  const harness = await makeHarness();
  const tokens = await Promise.all(
    Array.from({ length: count }, () => issueSessionToken(harness.url, ORIGIN)),
  );
  const playerIds = tokens.map((token) => {
    const resolved = harness.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("session did not resolve");
    return resolved.session.id;
  });
  const clients: TestClient[] = [];
  let code = "";
  for (let index = 0; index < count; index += 1) {
    const client = await harness.client(tokens[index] ?? "");
    clients.push(client);
    if (index === 0) {
      const snap = client.nextSnapshot((s) => s.phase === "lobby");
      expect(await client.emitAck("room:create", { name: `P${index}` })).toEqual({ ok: true });
      code = (await snap).room.code;
    } else {
      expect(await client.emitAck("room:join", { code, name: `P${index}` })).toEqual({
        ok: true,
      });
    }
  }
  const host = clients[0];
  if (host === undefined) throw new Error("missing client");
  const mapSnap = host.nextSnapshot((s) => s.phase === "map");
  expect(await host.emitAck("game:start", {})).toEqual({ ok: true });
  const map = await mapSnap;
  return { harness, clients, tokens, playerIds, map, code };
}

function forceResults(handle: AppHandle, playerId: string): void {
  const room = handle.rooms.getRoomForSession(playerId);
  if (room === undefined) throw new Error("missing room");
  const run = room.run;
  const results = computeResults({
    outcome: "defeat",
    reason: "wipe",
    durationMs: 12_345,
    roomsCleared: 2,
    seed: run.runSeed ?? "ABCDEF",
    boons: [],
    stats: run.stats,
    players: run.players,
  });
  room.run = {
    ...run,
    phase: "results",
    results,
    currentRoom: null,
    vote: null,
    singleOption: null,
    reachableNodeIds: [],
  };
}

async function yieldLoop(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("run network binding and wall-clock deadlines (F-038)", () => {
  it("auto-resolves an open map vote with zero votes at the 20 s deadline", async () => {
    const { harness, clients, playerIds, map } = await setupRoom(2);
    const [alice] = clients;
    if (alice === undefined) throw new Error("missing client");
    const vote = map.vote;
    if (vote === undefined) throw new Error("missing vote");
    expect(vote.deadlineMs).toBe(harness.fake.now() + 20_000);

    harness.fake.advance(19_999);
    expect(harness.handle.rooms.getRoomForSession(playerIds[0] ?? "")?.run.phase).toBe("map");
    const roomSnap = alice.nextSnapshot((s) => s.phase === "room");
    harness.fake.advance(1);
    const room = await roomSnap;
    expect(room.phase).toBe("room");
    expect(room.map?.current).toBeTruthy();
    expect(harness.handle.rooms.getRoomForSession(playerIds[0] ?? "")?.runner).not.toBeNull();
  });

  it("early-locks on strict majority and allows changing a vote before resolution", async () => {
    const first = await setupRoom(3);
    const vote = first.map.vote;
    if (vote === undefined) throw new Error("missing vote");
    const optionA = vote.options[0]?.id ?? "";
    const optionB = vote.options[1]?.id ?? "";
    expect(optionA).not.toBe(optionB);

    const [alice, bob, cara] = first.clients;
    if (alice === undefined || bob === undefined || cara === undefined) {
      throw new Error("missing clients");
    }
    expect(await alice.emitAck("vote:cast", { voteId: vote.id, option: optionA })).toEqual({
      ok: true,
    });
    const roomSnap = bob.nextSnapshot((s) => s.phase === "room");
    expect(await bob.emitAck("vote:cast", { voteId: vote.id, option: optionA })).toEqual({
      ok: true,
    });
    expect(await cara.emitAck("vote:cast", { voteId: vote.id, option: optionA })).toMatchObject({
      ok: false,
      error: { code: "VOTE_CLOSED" },
    });
    expect((await roomSnap).map?.current).toBe(optionA);

    const second = await setupRoom(3);
    const vote2 = second.map.vote;
    if (vote2 === undefined) throw new Error("missing vote");
    const a2 = vote2.options[0]?.id ?? "";
    const b2 = vote2.options[1]?.id ?? "";
    await second.clients[0]?.emitAck("vote:cast", { voteId: vote2.id, option: a2 });
    await second.clients[0]?.emitAck("vote:cast", { voteId: vote2.id, option: b2 });
    const resolved = second.clients[1]?.nextSnapshot((s) => s.phase === "room");
    await second.clients[1]?.emitAck("vote:cast", { voteId: vote2.id, option: b2 });
    expect((await resolved)?.map?.current).toBe(b2);
    expect(
      second.harness.handle.rooms.getRoomForSession(second.playerIds[0] ?? "")?.run.currentNodeId,
    ).toBe(b2);
  });

  it("uses host migration to change the deadline tiebreak", async () => {
    const { harness, clients, playerIds, map } = await setupRoom(3);
    const [alice, bob] = clients;
    if (alice === undefined || bob === undefined) throw new Error("missing clients");
    const vote = map.vote;
    if (vote === undefined) throw new Error("missing vote");
    const optionA = vote.options[0]?.id ?? "";
    const optionB = vote.options[1]?.id ?? "";
    expect(optionA).not.toBe(optionB);

    expect(await alice.emitAck("vote:cast", { voteId: vote.id, option: optionA })).toEqual({
      ok: true,
    });
    expect(await bob.emitAck("vote:cast", { voteId: vote.id, option: optionB })).toEqual({
      ok: true,
    });
    await yieldLoop();
    expect(harness.handle.rooms.getRoomForSession(playerIds[0] ?? "")?.run.phase).toBe("map");

    const hostMigrated = bob.nextSnapshot((s) => s.room.hostId === playerIds[1]);
    alice.close();
    await hostMigrated;
    await vi.waitFor(() =>
      expect(
        harness.handle.rooms
          .getRoomForSession(playerIds[0] ?? "")
          ?.run.players.find((player) => player.id === playerIds[0])?.connected,
      ).toBe(false),
    );

    const resolvedSnap = bob.nextSnapshot((s) => s.phase === "room");
    harness.fake.advance(20_000);
    const resolved = await resolvedSnap;
    expect(resolved.map?.current).toBe(optionB);
    expect(harness.handle.rooms.getRoomForSession(playerIds[1] ?? "")?.run.currentNodeId).toBe(
      optionB,
    );
  });

  it("single-option countdown auto-enters at 3 s and host map:enter skips early", async () => {
    const first = await setupRoom(2);
    const room = first.harness.handle.rooms.getRoomForSession(first.playerIds[0] ?? "");
    if (room === undefined) throw new Error("missing room");
    const nodeId = room.run.reachableNodeIds[0] ?? first.map.map?.nodes[0]?.id ?? "";
    room.run = {
      ...room.run,
      vote: null,
      singleOption: { nodeId, deadlineMs: first.harness.fake.now() + 3_000 },
      reachableNodeIds: [nodeId],
    };
    expect(await first.clients[1]?.emitAck("map:enter", {})).toMatchObject({
      ok: false,
      error: { code: "NOT_HOST" },
    });
    first.harness.fake.advance(2_999);
    expect(room.run.phase).toBe("map");
    const autoEnter = first.clients[1]?.nextSnapshot((s) => s.phase === "room");
    first.harness.fake.advance(1);
    expect((await autoEnter)?.phase).toBe("room");

    const second = await setupRoom(2);
    const room2 = second.harness.handle.rooms.getRoomForSession(second.playerIds[0] ?? "");
    if (room2 === undefined) throw new Error("missing room");
    const node2 = room2.run.reachableNodeIds[0] ?? "";
    room2.run = {
      ...room2.run,
      vote: null,
      singleOption: { nodeId: node2, deadlineMs: second.harness.fake.now() + 3_000 },
      reachableNodeIds: [node2],
    };
    const skipped = second.clients[0]?.nextSnapshot((s) => s.phase === "room");
    expect(await second.clients[0]?.emitAck("map:enter", {})).toEqual({ ok: true });
    expect((await skipped)?.phase).toBe("room");
    expect(room2.run.currentNodeId).toBe(node2);
  });

  it("prunes offline players on rematch and keeps connected players on toLobby", async () => {
    const first = await setupRoom(2);
    const host = first.clients[0];
    const guest = first.clients[1];
    if (host === undefined || guest === undefined) throw new Error("missing clients");
    forceResults(first.harness.handle, first.playerIds[0] ?? "");
    guest.close();
    await vi.waitFor(() =>
      expect(
        first.harness.handle.rooms
          .getRoomForSession(first.playerIds[1] ?? "")
          ?.run.players.find((player) => player.id === first.playerIds[1])?.connected,
      ).toBe(false),
    );
    const oldSeed = first.harness.handle.rooms.getRoomForSession(first.playerIds[0] ?? "")?.run
      .runSeed;
    const rematchSnap = host.nextSnapshot((s) => s.phase === "map");
    expect(await host.emitAck("game:rematch", {})).toEqual({ ok: true });
    const rematched = await rematchSnap;
    expect(rematched.players.map((p) => p.id)).toEqual([first.playerIds[0]]);
    expect(rematched.run?.seed).not.toBe(oldSeed);
    expect(first.harness.handle.rooms.getRoomForSession(first.playerIds[1] ?? "")).toBeUndefined();

    const second = await setupRoom(2);
    const host2 = second.clients[0];
    if (host2 === undefined) throw new Error("missing client");
    forceResults(second.harness.handle, second.playerIds[0] ?? "");
    const lobbySnap = host2.nextSnapshot((s) => s.phase === "lobby");
    expect(await host2.emitAck("game:toLobby", {})).toEqual({ ok: true });
    const lobby = await lobbySnap;
    expect(lobby.phase).toBe("lobby");
    expect(lobby.run).toBeUndefined();
    expect(lobby.map).toBeUndefined();
    expect(lobby.players.map((p) => p.name)).toEqual(["P0", "P1"]);
  });

  it("abandons a run after 20 s with all players disconnected, or cancels on reconnect", async () => {
    const expired = await setupRoom(1);
    const alice = expired.clients[0];
    if (alice === undefined) throw new Error("missing client");
    const code = expired.map.room.code;
    alice.close();
    await vi.waitFor(() =>
      expect(
        expired.harness.handle.rooms.getRoomForSession(expired.playerIds[0] ?? "")?.run.players[0]
          ?.connected,
      ).toBe(false),
    );
    expired.harness.fake.advance(19_999);
    expect(expired.harness.handle.rooms.get(code)?.run.phase).toBe("map");
    expired.harness.fake.advance(1);
    const lobby = expired.harness.handle.rooms.get(code);
    expect(lobby?.run.phase).toBe("lobby");
    expect(lobby?.run.players).toEqual([]);
    expect(
      expired.harness.handle.rooms.getRoomForSession(expired.playerIds[0] ?? ""),
    ).toBeUndefined();

    const cancelled = await setupRoom(1);
    const bob = cancelled.clients[0];
    if (bob === undefined) throw new Error("missing client");
    bob.close();
    await vi.waitFor(() =>
      expect(
        cancelled.harness.handle.rooms.getRoomForSession(cancelled.playerIds[0] ?? "")?.run
          .players[0]?.connected,
      ).toBe(false),
    );
    cancelled.harness.fake.advance(10_000);
    const returning = await cancelled.harness.client(cancelled.tokens[0] ?? "");
    await vi.waitFor(() => expect(returning.snapshots.length).toBeGreaterThan(0));
    expect(
      cancelled.harness.handle.rooms.getRoomForSession(cancelled.playerIds[0] ?? "")?.run.phase,
    ).toBe("map");
    cancelled.harness.fake.advance(10_001);
    expect(
      cancelled.harness.handle.rooms.getRoomForSession(cancelled.playerIds[0] ?? "")?.run.phase,
    ).toBe("room");
  });

  it("enforces the 5-minute zero-input abandon and 45-minute hard cap", async () => {
    const idle = await setupRoom(1);
    const alice = idle.clients[0];
    if (alice === undefined) throw new Error("missing client");
    const idleRoom = idle.harness.handle.rooms.getRoomForSession(idle.playerIds[0] ?? "");
    if (idleRoom === undefined) throw new Error("missing idle room");
    idleRoom.run = { ...idleRoom.run, vote: null };
    const lobbySnap = alice.nextSnapshot((s) => s.phase === "lobby");
    idle.harness.fake.advance(300_000);
    expect(idle.harness.handle.rooms.getRoomForSession(idle.playerIds[0] ?? "")?.run.phase).toBe(
      "lobby",
    );
    expect((await lobbySnap).phase).toBe("lobby");
    expect(
      idle.harness.handle.rooms.getRoomForSession(idle.playerIds[0] ?? "")?.run.runSeed,
    ).toBeNull();

    const capped = await setupRoom(1);
    const host = capped.clients[0];
    const room = capped.harness.handle.rooms.getRoomForSession(capped.playerIds[0] ?? "");
    if (host === undefined || room === undefined) throw new Error("missing room");
    room.run = {
      ...room.run,
      runStartedAtMs: capped.harness.fake.now() - 45 * 60 * 1000 - 1,
      lastInputAtMs: capped.harness.fake.now(),
    };
    const resultsSnap = host.nextSnapshot((s) => s.phase === "results");
    capped.harness.fake.advance(250);
    expect(
      capped.harness.handle.rooms.getRoomForSession(capped.playerIds[0] ?? "")?.run.phase,
    ).toBe("results");
    expect((await resultsSnap).results).toMatchObject({ outcome: "defeat", reason: "time_cap" });
  });

  it("does not broadcast duplicate snapshots on clock-only sweeps and guards command payloads", async () => {
    const { harness, clients } = await setupRoom(1);
    const alice = clients[0];
    if (alice === undefined) throw new Error("missing client");
    const before = alice.snapshots.length;
    harness.fake.advance(2_000);
    await yieldLoop();
    expect(alice.snapshots.length).toBe(before);

    expect(await alice.emitAck("game:toLobby", {})).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });
    expect(await alice.emitAck("game:rematch", { extra: true })).toMatchObject({
      ok: false,
      error: { code: "INVALID_STATE" },
    });
  });
});
