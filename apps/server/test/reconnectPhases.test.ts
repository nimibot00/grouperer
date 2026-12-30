import { computeResults } from "@grouperer/game";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle } from "../src/index.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

interface Context {
  readonly handle: AppHandle;
  readonly url: string;
  readonly fake: ReturnType<typeof createTestClock>["fake"];
  readonly clients: TestClient[];
  readonly tokens: string[];
  readonly playerIds: string[];
  dispose(): Promise<void>;
}

const contexts: Context[] = [];

afterEach(async () => {
  while (contexts.length > 0) {
    const context = contexts.pop();
    if (context !== undefined) await context.dispose();
  }
});

async function setupTwo(): Promise<Context> {
  const testClock = createTestClock();
  const running = await startTestApp(testConfig({ appOrigins: [ORIGIN] }), testClock.clock);
  const tokens = await Promise.all([
    issueSessionToken(running.url, ORIGIN),
    issueSessionToken(running.url, ORIGIN),
  ]);
  const playerIds = tokens.map((token) => {
    const resolved = running.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("session did not resolve");
    return resolved.session.id;
  });
  const clients: TestClient[] = [];
  for (let index = 0; index < 2; index += 1) {
    const client = connectClient(running.url, ORIGIN, tokens[index] ?? "");
    clients.push(client);
    expect(await client.connected).toBe(true);
  }
  const context: Context = {
    handle: running.handle,
    url: running.url,
    fake: testClock.fake,
    clients,
    tokens,
    playerIds,
    async dispose(): Promise<void> {
      for (const client of clients) client.close();
      await running.handle.close();
    },
  };
  contexts.push(context);
  return context;
}

function connectGuest(context: Context): TestClient {
  const client = connectClient(context.url, ORIGIN, context.tokens[1] ?? "");
  context.clients.push(client);
  return client;
}

describe("reconnect across every run phase (F-041 / B-003 regression)", () => {
  it("restores membership, snapshots, votes and frames across lobby/map/room/reward/results", async () => {
    const context = await setupTwo();
    const host = context.clients[0];
    let guest = context.clients[1];
    if (host === undefined || guest === undefined) throw new Error("missing clients");
    const hostId = context.playerIds[0] ?? "";
    const guestId = context.playerIds[1] ?? "";

    // Lobby create/join
    const hostSnap = host.nextSnapshot((s) => s.phase === "lobby");
    expect(await host.emitAck("room:create", { name: "Host" })).toEqual({ ok: true });
    const created = await hostSnap;
    const code = created.room.code;
    const joined = host.nextSnapshot((s) => s.players.length === 2);
    await guest.emitAck("room:join", { code, name: "Guest" });
    await joined;

    // 1. Lobby reconnect
    let offline = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await offline;
    const reconnectLobby = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === true,
    );
    guest = connectGuest(context);
    const reconnectLobbyEvent = guest.nextSnapshot((s) => s.phase === "lobby");
    expect(await guest.connected).toBe(true);
    await Promise.all([reconnectLobby, reconnectLobbyEvent]);

    // 2. Map vote reconnect (vote stays open and recorded votes persist)
    const mapSnap = host.nextSnapshot((s) => s.phase === "map");
    expect(await host.emitAck("game:start", {})).toEqual({ ok: true });
    const map = await mapSnap;
    const vote = map.vote;
    if (vote === undefined) throw new Error("missing map vote");
    const option = vote.options[0]?.id ?? "";
    expect(await host.emitAck("vote:cast", { voteId: vote.id, option })).toEqual({ ok: true });
    await vi.waitFor(() =>
      expect(context.handle.rooms.getRoomForSession(hostId)?.run.vote?.votes[hostId]).toBe(option),
    );
    offline = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await offline;
    const reconnectMap = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === true,
    );
    guest = connectGuest(context);
    const guestMapSnap = guest.nextSnapshot((s) => s.phase === "map");
    expect(await guest.connected).toBe(true);
    await Promise.all([reconnectMap, guestMapSnap]);
    const mapAgain = await guestMapSnap;
    expect(mapAgain.vote?.id).toBe(vote.id);
    expect(mapAgain.vote?.votes[hostId]).toBe(option);
    expect(mapAgain.vote?.yourVote).toBeNull();

    // 3. Room intro reconnect
    const roomSnapHost = host.nextSnapshot((s) => s.phase === "room");
    const roomSnapGuest = guest.nextSnapshot((s) => s.phase === "room");
    expect(await guest.emitAck("vote:cast", { voteId: vote.id, option })).toEqual({ ok: true });
    await Promise.all([roomSnapHost, roomSnapGuest]);
    offline = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await offline;
    const introSnapHost = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === true,
    );
    guest = connectGuest(context);
    const introSnapGuest = guest.nextSnapshot((s) => s.phase === "room");
    expect(await guest.connected).toBe(true);
    await Promise.all([introSnapHost, introSnapGuest]);
    expect((await introSnapGuest).roomMeta?.roomPhase).toBe("intro");

    // 4. Room active reconnect + latest frame sync with bumped epoch
    const activeHost = host.nextSnapshot((s) => s.roomMeta?.roomPhase === "active");
    const activeGuest = guest.nextSnapshot((s) => s.roomMeta?.roomPhase === "active");
    context.fake.advance(2_000);
    await Promise.all([activeHost, activeGuest]);
    const epochBefore = context.handle.rooms.getRoomForSession(hostId)?.run.inputEpoch ?? 0;
    offline = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await offline;
    context.fake.advance(200);
    const reconnectActive = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === true,
    );
    guest = connectGuest(context);
    const activeAgain = guest.nextSnapshot((s) => s.phase === "room");
    expect(await guest.connected).toBe(true);
    await Promise.all([reconnectActive, activeAgain]);
    expect((await activeAgain).roomMeta?.roomPhase).toBe("active");
    await vi.waitFor(() => expect(guest?.frames.length ?? 0).toBeGreaterThan(0));
    const latestFrame = guest.frames.at(-1);
    expect(latestFrame?.e).toBe(epochBefore + 1);
    expect(latestFrame?.a).toBe(-1);

    // 5. Cleared and failed sub-phase reconnect snapshots/frames
    const room = context.handle.rooms.getRoomForSession(hostId);
    if (room === undefined) throw new Error("missing room");
    const currentRoom = room.run.currentRoom;
    if (currentRoom === null) throw new Error("missing current room");
    for (const phase of ["cleared", "failed"] as const) {
      room.run = {
        ...room.run,
        currentRoom: {
          ...currentRoom,
          roomState: { ...currentRoom.roomState, phase },
        },
      };
      const subPhaseSnap = host.nextSnapshot((s) => s.roomMeta?.roomPhase === phase);
      context.handle.roomGateway.sendSnapshot(hostId, room);
      await subPhaseSnap;
      if (guest.socket.connected) {
        const guestOffline = host.nextSnapshot(
          (s) => s.players.find((p) => p.id === guestId)?.connected === false,
        );
        guest.close();
        await guestOffline;
      }
      guest = connectGuest(context);
      const guestSubPhase = guest.nextSnapshot((s) => s.roomMeta?.roomPhase === phase);
      expect(await guest.connected).toBe(true);
      expect((await guestSubPhase).roomMeta?.roomPhase).toBe(phase);
      await vi.waitFor(() => expect(guest?.frames.length ?? 0).toBeGreaterThan(0));
      expect(guest.frames.at(-1)?.s).toBe(phase);
    }

    // 6. Reward phase reconnect restores open reward vote
    const rewardNow = context.fake.now();
    room.run = {
      ...room.run,
      phase: "reward",
      currentRoom: null,
      vote: {
        id: "reward:n1-1",
        kind: "reward",
        options: ["sharp_wick", "hot_hands", "long_reach"],
        votes: { [hostId]: "sharp_wick" },
        openedAtMs: rewardNow,
        deadlineMs: rewardNow + 20_000,
      },
      singleOption: null,
      reachableNodeIds: [],
      results: null,
    };
    const guestOfflineReward = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await guestOfflineReward;
    guest = connectGuest(context);
    const rewardSnap = guest.nextSnapshot((s) => s.phase === "reward");
    expect(await guest.connected).toBe(true);
    const reward = await rewardSnap;
    expect(reward.vote?.id).toBe("reward:n1-1");
    expect(reward.vote?.votes[hostId]).toBe("sharp_wick");
    expect(reward.vote?.options.map((o) => o.id)).toEqual([
      "sharp_wick",
      "hot_hands",
      "long_reach",
    ]);

    // 7. Results phase reconnect returns results snapshot
    const finalRun = room.run;
    const results = computeResults({
      outcome: "defeat",
      reason: "wipe",
      durationMs: 9_000,
      roomsCleared: 1,
      seed: finalRun.runSeed ?? "ABCDEF",
      boons: [],
      stats: finalRun.stats,
      players: finalRun.players,
    });
    room.run = {
      ...finalRun,
      phase: "results",
      currentRoom: null,
      vote: null,
      singleOption: null,
      reachableNodeIds: [],
      results,
    };
    const guestOfflineResults = host.nextSnapshot(
      (s) => s.players.find((p) => p.id === guestId)?.connected === false,
    );
    guest.close();
    await guestOfflineResults;
    guest = connectGuest(context);
    const resultsSnap = guest.nextSnapshot((s) => s.phase === "results");
    expect(await guest.connected).toBe(true);
    const resultView = await resultsSnap;
    expect(resultView.results).toMatchObject({ outcome: "defeat", reason: "wipe" });
    expect(resultView.players).toHaveLength(2);
  });
});
