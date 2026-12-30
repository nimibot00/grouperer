import type { InputFrame } from "@grouperer/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppHandle, ServerClock } from "../src/index.js";
import { LagSimulator } from "./helpers/lagSimulator.js";
import { connectClient, issueSessionToken, type TestClient } from "./helpers/socketClient.js";
import { createTestClock, startTestApp, testConfig } from "./helpers/testApp.js";

const ORIGIN = "http://test.local";

interface ActiveRoomContext {
  readonly handle: AppHandle;
  readonly token: string;
  readonly playerId: string;
  readonly client: TestClient;
  readonly fake: ReturnType<typeof createTestClock>["fake"];
  dispose(): Promise<void>;
}

const contexts: ActiveRoomContext[] = [];

afterEach(async () => {
  while (contexts.length > 0) {
    const context = contexts.pop();
    if (context !== undefined) await context.dispose();
  }
});

function segmentHitsCircle(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  cx: number,
  cz: number,
  radius: number,
): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lengthSq = dx * dx + dz * dz;
  const t =
    lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((cx - x1) * dx + (cz - z1) * dz) / lengthSq));
  const px = x1 + dx * t;
  const pz = z1 + dz * t;
  return Math.hypot(px - cx, pz - cz) <= radius;
}

interface EnemyAimSnapshot {
  readonly playerX: number;
  readonly playerZ: number;
  readonly enemyX: number;
  readonly enemyZ: number;
  readonly currentEnemyX: number;
  readonly currentEnemyZ: number;
  readonly viewTick: number;
}

function hasClearLine(
  handle: AppHandle,
  playerId: string,
  enemyId: number,
): EnemyAimSnapshot | null {
  const room = handle.rooms.getRoomForSession(playerId);
  const roomState = room?.run.currentRoom?.roomState;
  if (room === undefined || roomState === undefined) return null;
  const player = roomState.players.find((candidate) => candidate.id === 1)?.actor;
  const current = roomState.enemies.find(
    (candidate) => candidate.actor.id === enemyId && candidate.actor.status === "up",
  )?.actor;
  if (player === undefined || current === undefined) return null;
  const historyEntry = roomState.enemyHistory.at(-1);
  if (historyEntry === undefined) return null;
  const snapshot = historyEntry.enemies.find((enemy) => enemy.id === enemyId && enemy.alive);
  if (snapshot === undefined) return null;
  const distance = Math.hypot(snapshot.x - player.x, snapshot.z - player.z);
  if (distance > 10 || distance < 1.5) return null;
  for (const other of historyEntry.enemies) {
    if (other.id === enemyId || !other.alive) continue;
    if (
      segmentHitsCircle(
        player.x,
        player.z,
        snapshot.x,
        snapshot.z,
        other.x,
        other.z,
        other.radius + 0.25,
      )
    ) {
      return null;
    }
  }
  for (const circle of roomState.geometry.circles) {
    if (
      segmentHitsCircle(
        player.x,
        player.z,
        snapshot.x,
        snapshot.z,
        circle.x,
        circle.z,
        circle.r + 0.05,
      )
    ) {
      return null;
    }
  }
  return {
    playerX: player.x,
    playerZ: player.z,
    enemyX: snapshot.x,
    enemyZ: snapshot.z,
    currentEnemyX: current.x,
    currentEnemyZ: current.z,
    viewTick: historyEntry.tick,
  };
}

async function setupActiveEnemy(clock?: ServerClock): Promise<{
  context: ActiveRoomContext;
  enemyId: number;
  snapshot: EnemyAimSnapshot;
}> {
  const testClock = createTestClock();
  const running = await startTestApp(
    testConfig({ appOrigins: [ORIGIN] }),
    clock ?? testClock.clock,
  );
  const token = await issueSessionToken(running.url, ORIGIN);
  const resolved = running.handle.sessions.resolve(token);
  if (resolved.status !== "ok") throw new Error("session did not resolve");
  const playerId = resolved.session.id;
  const client = connectClient(running.url, ORIGIN, token);
  expect(await client.connected).toBe(true);
  const context: ActiveRoomContext = {
    handle: running.handle,
    token,
    playerId,
    client,
    fake: testClock.fake,
    async dispose(): Promise<void> {
      client.close();
      await running.handle.close();
    },
  };
  contexts.push(context);

  let snap = client.nextSnapshot((s) => s.phase === "lobby");
  expect(await client.emitAck("room:create", { name: "Shooter" })).toEqual({ ok: true });
  const lobby = await snap;
  void lobby;
  const room = running.handle.rooms.getRoomForSession(playerId);
  if (room === undefined) throw new Error("missing room before start");
  // Deterministic fixture seed avoids random room/layout seeds where no enemy crosses a clear line.
  room.run = { ...room.run, presetSeed: "R9W4TC" };
  snap = client.nextSnapshot((s) => s.phase === "map");
  expect(await client.emitAck("game:start", {})).toEqual({ ok: true });
  const map = await snap;
  const vote = map.vote;
  if (vote === undefined) throw new Error("missing map vote");
  const attackOption = vote.options.find(
    (option) => map.map?.nodes.find((node) => node.id === option.id)?.type === "attack",
  );
  const roomSnap = client.nextSnapshot((s) => s.phase === "room");
  expect(
    await client.emitAck("vote:cast", {
      voteId: vote.id,
      option: attackOption?.id ?? vote.options[0]?.id ?? "",
    }),
  ).toEqual({ ok: true });
  await roomSnap;
  const activeSnap = client.nextSnapshot((s) => s.roomMeta?.roomPhase === "active", 5000);
  context.fake.advance(2_000);
  await activeSnap;

  // Wait until an enemy has spawned and has a clear shot line.
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const room = context.handle.rooms.getRoomForSession(playerId);
    const roomState = room?.run.currentRoom?.roomState;
    if (roomState !== undefined) {
      for (const enemy of roomState.enemies) {
        if (enemy.actor.status !== "up") continue;
        const clear = hasClearLine(context.handle, playerId, enemy.actor.id);
        if (clear !== null) {
          return { context, enemyId: enemy.actor.id, snapshot: clear };
        }
      }
    }
    context.fake.advance(50);
  }
  throw new Error("no enemy with clear line spawned");
}

function moveEnemyFar(handle: AppHandle, playerId: string, enemyId: number): void {
  const room = handle.rooms.getRoomForSession(playerId);
  const currentRoom = room?.run.currentRoom;
  if (room === undefined || currentRoom === null || currentRoom === undefined) {
    throw new Error("missing room");
  }
  const roomState = currentRoom.roomState;
  const player = roomState.players[0]?.actor;
  const target = roomState.enemies.find((enemy) => enemy.actor.id === enemyId)?.actor;
  if (player === undefined || target === undefined) throw new Error("missing actors");
  const oldDx = target.x - player.x;
  const oldDz = target.z - player.z;
  const oldLen = Math.hypot(oldDx, oldDz) || 1;
  let bestX = 0;
  let bestZ = 0;
  let bestScore = -1;
  for (let ix = -2; ix <= 2; ix += 1) {
    for (let iz = -2; iz <= 2; iz += 1) {
      const x = (roomState.geometry.bounds.halfW - 1.5) * (ix / 2);
      const z = (roomState.geometry.bounds.halfD - 1.5) * (iz / 2);
      const rx = x - player.x;
      const rz = z - player.z;
      const rayProjection = (rx * oldDx + rz * oldDz) / oldLen;
      const perpDistance = Math.abs(rx * oldDz - rz * oldDx) / oldLen;
      if (rayProjection < 0 || perpDistance < 3) continue;
      let inPillar = false;
      for (const circle of roomState.geometry.circles) {
        if (Math.hypot(x - circle.x, z - circle.z) < circle.r + 1.2) {
          inPillar = true;
          break;
        }
      }
      if (inPillar) continue;
      const score = perpDistance - Math.hypot(x - target.x, z - target.z) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestZ = z;
      }
    }
  }
  room.run = {
    ...room.run,
    currentRoom: {
      ...currentRoom,
      roomState: {
        ...roomState,
        enemies: roomState.enemies.map((enemy) =>
          enemy.actor.id === enemyId
            ? { ...enemy, actor: { ...enemy.actor, x: bestX, z: bestZ } }
            : enemy,
        ),
      },
    },
  };
}

function aimInput(
  seq: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  viewTick: number,
): InputFrame {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const length = Math.hypot(dx, dz) || 1;
  return {
    seq,
    moveX: 0,
    moveY: 0,
    aimX: dx / length,
    aimY: dz / length,
    fire: true,
    dash: false,
    interact: false,
    viewTick,
  };
}

function enemyHp(handle: AppHandle, playerId: string, enemyId: number): number {
  const room = handle.rooms.getRoomForSession(playerId);
  const enemy = room?.run.currentRoom?.roomState.enemies.find(
    (candidate) => candidate.actor.id === enemyId,
  );
  return enemy?.actor.hp ?? 0;
}

async function queueInput(context: ActiveRoomContext, frame: InputFrame): Promise<void> {
  context.client.socket.emit("input", frame);
  await vi.waitFor(() =>
    expect(context.handle.rooms.pendingInputCount(context.playerId)).toBeGreaterThanOrEqual(1),
  );
}

describe("lag/loss simulator", () => {
  it("is deterministic for a seeded profile and models half-RTT, jitter and drops", () => {
    const runSim = () => {
      const testClock = createTestClock();
      const seen: number[] = [];
      const sim = new LagSimulator({
        profile: { rttMs: 120, jitterMs: 10, dropRate: 0.25 },
        seed: "lag-seed-1",
        schedule: (callback, delayMs) => {
          testClock.clock.setTimeout(callback, delayMs);
        },
      });
      for (let i = 0; i < 40; i += 1) {
        sim.deliver(i, (value) => seen.push(value));
      }
      testClock.fake.advance(200);
      return { seen, stats: sim.stats };
    };
    const a = runSim();
    const b = runSim();
    expect(a.seen).toEqual(b.seen);
    expect(a.stats).toEqual(b.stats);
    expect(a.stats.delivered + a.stats.dropped).toBe(40);
    expect(a.stats.dropped).toBeGreaterThan(0);
    expect(a.stats.delivered).toBeGreaterThan(0);
    expect(a.stats.maxDelayMs).toBeLessThanOrEqual(70);
    expect(a.stats.maxDelayMs).toBeGreaterThanOrEqual(50);
  });
});

describe("hit registration under latency and viewTick clamp (SEC-AIM-01)", () => {
  for (const rttMs of [0, 60, 120, 180]) {
    it(`registers a rewound shot at ${rttMs} ms RTT`, async () => {
      const { context, enemyId, snapshot } = await setupActiveEnemy();
      const targetHpBefore = enemyHp(context.handle, context.playerId, enemyId);
      // Move the live enemy far away; only the rewound history has it on the ray.
      moveEnemyFar(context.handle, context.playerId, enemyId);
      const lagTicks = Math.min(3, Math.max(0, Math.round(rttMs / 60)));
      for (let i = 0; i < lagTicks; i += 1) {
        context.fake.advance(50);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await queueInput(
        context,
        aimInput(
          0,
          snapshot.playerX,
          snapshot.playerZ,
          snapshot.enemyX,
          snapshot.enemyZ,
          snapshot.viewTick,
        ),
      );
      context.fake.advance(50);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(enemyHp(context.handle, context.playerId, enemyId)).toBeLessThan(targetHpBefore);
    });
  }

  it("clamps stale viewTick to at most 5 ticks (250 ms) of rewind", async () => {
    const { context, enemyId, snapshot } = await setupActiveEnemy();
    const targetHpBefore = enemyHp(context.handle, context.playerId, enemyId);
    const staleViewTick = snapshot.viewTick;
    moveEnemyFar(context.handle, context.playerId, enemyId);
    // Advance beyond the 5-tick rewind window while keeping the old tick in the 8-tick ring.
    for (let i = 0; i < 7; i += 1) {
      context.fake.advance(50);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await queueInput(
      context,
      aimInput(
        0,
        snapshot.playerX,
        snapshot.playerZ,
        snapshot.enemyX,
        snapshot.enemyZ,
        staleViewTick,
      ),
    );
    context.fake.advance(50);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(enemyHp(context.handle, context.playerId, enemyId)).toBe(targetHpBefore);
  });

  it("clamps future/abusive viewTick without error and rejects malformed input safely", async () => {
    const { context, enemyId, snapshot } = await setupActiveEnemy();
    const targetHpBefore = enemyHp(context.handle, context.playerId, enemyId);
    context.client.socket.emit("input", {
      ...aimInput(99, snapshot.playerX, snapshot.playerZ, snapshot.enemyX, snapshot.enemyZ, 5),
      viewTick: -1,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(context.client.socket.connected).toBe(true);
    await queueInput(
      context,
      aimInput(
        0,
        snapshot.playerX,
        snapshot.playerZ,
        snapshot.currentEnemyX,
        snapshot.currentEnemyZ,
        Number.MAX_SAFE_INTEGER,
      ),
    );
    context.fake.advance(50);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(enemyHp(context.handle, context.playerId, enemyId)).toBeLessThan(targetHpBefore);
  });
});
