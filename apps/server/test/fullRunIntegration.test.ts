import { createBotPolicy } from "@grouperer/game";
import type { GameEvents, GameFrame, RoomSnapshot } from "@grouperer/protocol";
import {
  EVENT_CODES,
  GameEventsSchema,
  GameFrameSchema,
  RoomSnapshotSchema,
} from "@grouperer/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle } from "../src/index.js";
import {
  buildRoomBotDecisions,
  chooseMapOptionForTest,
  chooseRewardOptionForTest,
  inputFromDecision,
} from "./helpers/botDriver.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";
const SEED = "R9W4TC";

interface FullApp {
  readonly handle: AppHandle;
  readonly url: string;
  readonly fake: ReturnType<typeof createTestClock>["fake"];
  readonly clients: TestClient[];
  readonly tokens: string[];
  readonly playerIds: string[];
  dispose(): Promise<void>;
}

const openApps: FullApp[] = [];

afterEach(async () => {
  while (openApps.length > 0) {
    const app = openApps.pop();
    if (app !== undefined) await app.dispose();
  }
});

async function setupFourClients(): Promise<FullApp> {
  const testClock = createTestClock();
  const running = await startTestApp(testConfig({ appOrigins: [ORIGIN] }), testClock.clock);
  const tokens = await Promise.all(
    Array.from({ length: 4 }, () => issueSessionToken(running.url, ORIGIN)),
  );
  const playerIds = tokens.map((token) => {
    const resolved = running.handle.sessions.resolve(token);
    if (resolved.status !== "ok") throw new Error("session did not resolve");
    return resolved.session.id;
  });
  const clients: TestClient[] = [];
  let code = "";
  for (let index = 0; index < 4; index += 1) {
    const token = tokens[index] ?? "";
    const client = connectClient(running.url, ORIGIN, token);
    clients.push(client);
    expect(await client.connected).toBe(true);
    if (index === 0) {
      const snap = client.nextSnapshot((s) => s.phase === "lobby");
      expect(await client.emitAck("room:create", { name: "P0" })).toEqual({ ok: true });
      code = (await snap).room.code;
    } else {
      expect(await client.emitAck("room:join", { code, name: `P${index}` })).toEqual({ ok: true });
    }
  }
  const app: FullApp = {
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
  openApps.push(app);
  return app;
}

async function yieldLoop(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

interface ValidationStats {
  frames: number;
  events: number;
  snapshots: number;
  badFrames: number;
  badEvents: number;
  badSnapshots: number;
  maxFrameBytes: number;
  maxEventBytes: number;
  maxSnapshotBytes: number;
  eventCodes: Set<string>;
  epochs: Set<number>;
}

function attachValidators(clients: readonly TestClient[]): ValidationStats {
  const stats: ValidationStats = {
    frames: 0,
    events: 0,
    snapshots: 0,
    badFrames: 0,
    badEvents: 0,
    badSnapshots: 0,
    maxFrameBytes: 0,
    maxEventBytes: 0,
    maxSnapshotBytes: 0,
    eventCodes: new Set(),
    epochs: new Set(),
  };
  for (const client of clients) {
    client.socket.on("game:frame", (frame: GameFrame) => {
      stats.frames += 1;
      stats.epochs.add(frame.e);
      const text = JSON.stringify(frame);
      stats.maxFrameBytes = Math.max(stats.maxFrameBytes, Buffer.byteLength(text));
      if (!GameFrameSchema.safeParse(frame).success || Buffer.byteLength(text) > 6144) {
        stats.badFrames += 1;
      }
    });
    client.socket.on("game:events", (batch: GameEvents) => {
      stats.events += 1;
      const text = JSON.stringify(batch);
      stats.maxEventBytes = Math.max(stats.maxEventBytes, Buffer.byteLength(text));
      if (!GameEventsSchema.safeParse(batch).success || Buffer.byteLength(text) > 4096) {
        stats.badEvents += 1;
      }
      for (const tuple of batch.ev) {
        const code = String(tuple[0]);
        stats.eventCodes.add(code);
        if (!(EVENT_CODES as readonly string[]).includes(code)) stats.badEvents += 1;
      }
    });
    client.socket.on("room:snapshot", (snapshot: RoomSnapshot) => {
      stats.snapshots += 1;
      const text = JSON.stringify(snapshot);
      stats.maxSnapshotBytes = Math.max(stats.maxSnapshotBytes, Buffer.byteLength(text));
      if (!RoomSnapshotSchema.safeParse(snapshot).success || Buffer.byteLength(text) > 16_384) {
        stats.badSnapshots += 1;
      }
    });
  }
  return stats;
}

async function waitForQueuedInputs(handle: AppHandle, playerIds: readonly string[]): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (playerIds.every((id) => handle.rooms.pendingInputCount(id) >= 1)) return;
    await yieldLoop();
  }
  throw new Error("inputs were not queued in time");
}

async function castVotes(app: FullApp, phase: "map" | "reward"): Promise<void> {
  const room = app.handle.rooms.getRoomForSession(app.playerIds[0] ?? "");
  if (room === undefined) throw new Error("missing room");
  const vote = room.run.vote;
  if (vote === null || vote === undefined) throw new Error("missing vote");
  for (let index = 0; index < app.clients.length; index += 1) {
    const playerId = app.playerIds[index] ?? "";
    const client = app.clients[index];
    if (client === undefined) continue;
    if (room.run.phase !== phase || room.run.vote === null || room.run.vote.id !== vote.id) {
      break;
    }
    const option =
      phase === "map"
        ? chooseMapOptionForTest(room.run, playerId, vote.id, SEED, "attack-first")
        : chooseRewardOptionForTest(room.run, playerId, vote.id, SEED, "utility");
    const ack = await client.emitAck("vote:cast", { voteId: vote.id, option });
    if (!ack.ok && !["VOTE_CLOSED", "INVALID_PHASE", "NOTHING_TO_DO"].includes(ack.error.code)) {
      throw new Error(`vote failed: ${ack.error.code}`);
    }
  }
  await yieldLoop();
  if (room.run.phase === phase && room.run.vote !== null && room.run.vote.id === vote.id) {
    throw new Error(`vote remained open in ${phase} phase`);
  }
}

async function driveRoom(app: FullApp, maxTicks: number): Promise<number> {
  const hostId = app.playerIds[0] ?? "";
  const room = app.handle.rooms.getRoomForSession(hostId);
  if (room === undefined) throw new Error("missing room");
  const policies = new Map(
    [1, 2, 3, 4].map((actorId) => [
      actorId,
      createBotPolicy("team", {
        seed: `${SEED}:bot:${actorId}:team`,
        testOnlyAimbot: true,
      }),
    ]),
  );
  const clientByActor = new Map<number, TestClient>();
  for (let index = 0; index < app.clients.length; index += 1) {
    const client = app.clients[index];
    if (client !== undefined) clientByActor.set(index + 1, client);
  }
  const seqByActor = new Map<number, number>();
  const epochByActor = new Map<number, number>();
  let ticks = 0;

  while (room.run.phase === "room") {
    if (ticks >= maxTicks) throw new Error("room exceeded integration tick budget");
    const current = room.run.currentRoom;
    if (current === null) throw new Error("room phase without current room");
    const roomState = current.roomState;
    if (roomState.phase === "active") {
      const decisions = buildRoomBotDecisions(room.run, roomState, policies);
      const epoch = room.run.inputEpoch;
      for (const [actorId, decision] of decisions) {
        const client = clientByActor.get(actorId);
        if (client === undefined) continue;
        if (epochByActor.get(actorId) !== epoch) {
          epochByActor.set(actorId, epoch);
          seqByActor.set(actorId, 0);
        }
        const seq = seqByActor.get(actorId) ?? 0;
        seqByActor.set(actorId, seq + 1);
        client.socket.emit("input", inputFromDecision(decision, seq, roomState.activeTick));
      }
      await waitForQueuedInputs(app.handle, app.playerIds);
    }
    app.fake.advance(50);
    ticks += 1;
    await yieldLoop();
    if (ticks % 100 === 0) {
      for (const client of app.clients) {
        client.frames.length = 0;
        client.events.length = 0;
        client.timeline.length = 0;
      }
    }
  }
  return ticks;
}

describe("F-041 real Socket.IO integration suite", () => {
  it("completes a deterministic 4-player full run over sockets and validates frames/events/snapshots", async () => {
    const app = await setupFourClients();
    const host = app.clients[0];
    if (host === undefined) throw new Error("missing host");
    const room = app.handle.rooms.getRoomForSession(app.playerIds[0] ?? "");
    if (room === undefined) throw new Error("missing room");
    // Test-only fixed seed fixture for deterministic full-run reproducibility (C8 §2).
    room.run = { ...room.run, presetSeed: SEED };
    const stats = attachValidators(app.clients);

    expect(await host.emitAck("game:start", {})).toEqual({ ok: true });
    let iterations = 0;
    let totalTicks = 0;
    while (room.run.phase !== "results") {
      iterations += 1;
      if (iterations > 1000) throw new Error("run did not finish within iteration budget");
      if (room.run.phase === "map") {
        if (room.run.singleOption !== null) {
          expect(await host.emitAck("map:enter", {})).toEqual({ ok: true });
          await yieldLoop();
        } else {
          await castVotes(app, "map");
        }
      } else if (room.run.phase === "reward") {
        await castVotes(app, "reward");
      } else if (room.run.phase === "room") {
        totalTicks += await driveRoom(app, 25_000);
      } else {
        throw new Error(`unexpected run phase ${room.run.phase}`);
      }
    }

    expect(room.run.results).not.toBeNull();
    expect(room.run.results).toMatchObject({
      outcome: "victory",
      reason: "boss_defeated",
      roomsCleared: 6,
      seed: SEED,
    });
    expect(room.run.results?.players).toHaveLength(4);
    const boonPicks = (room.run.results?.boons ?? []).reduce((sum, boon) => sum + boon.tier, 0);
    expect(boonPicks).toBe(5);
    expect(totalTicks).toBeGreaterThan(0);

    await vi.waitFor(() => {
      for (const client of app.clients) {
        expect(client.snapshots.at(-1)?.phase).toBe("results");
      }
    });
    for (const client of app.clients) {
      const last = client.snapshots.at(-1);
      expect(last?.results?.outcome).toBe("victory");
      expect(last?.results?.reason).toBe("boss_defeated");
      expect(last?.players).toHaveLength(4);
      let previousVersion = -1;
      for (const snapshot of client.snapshots) {
        expect(snapshot.v).toBeGreaterThanOrEqual(previousVersion);
        previousVersion = snapshot.v;
      }
    }

    expect(stats.badFrames).toBe(0);
    expect(stats.badEvents).toBe(0);
    expect(stats.badSnapshots).toBe(0);
    expect(stats.frames).toBeGreaterThan(0);
    expect(stats.events).toBeGreaterThan(0);
    expect(stats.maxFrameBytes).toBeLessThanOrEqual(6144);
    expect(stats.maxEventBytes).toBeLessThanOrEqual(4096);
    expect(stats.maxSnapshotBytes).toBeLessThanOrEqual(16_384);
    expect(stats.eventCodes.has("spawn")).toBe(true);
    expect(stats.eventCodes.has("beam")).toBe(true);
    expect(stats.eventCodes.has("boss_death")).toBe(true);
    expect(stats.epochs.size).toBeGreaterThan(1);

    const oldSeed = room.run.runSeed;
    const rematchSnap = host.nextSnapshot((s) => s.phase === "map");
    expect(await host.emitAck("game:rematch", {})).toEqual({ ok: true });
    const rematched = await rematchSnap;
    expect(rematched.phase).toBe("map");
    expect(rematched.players).toHaveLength(4);
    expect(rematched.run?.seed).not.toBe(oldSeed);
    expect(rematched.run?.boons).toEqual([]);
  }, 120_000);
});
