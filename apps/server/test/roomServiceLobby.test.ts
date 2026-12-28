import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import { generateRoomCode, RoomService, type RoomServiceOptions } from "../src/index.js";
import { createTestClock } from "./helpers/testApp.js";

function makeService(overrides: Partial<RoomServiceOptions> = {}): {
  service: RoomService;
  fake: ReturnType<typeof createTestClock>["fake"];
  clock: ReturnType<typeof createTestClock>["clock"];
} {
  const { fake, clock } = createTestClock();
  const service = new RoomService({
    clock,
    sweepIntervalMs: 250,
    ...overrides,
  });
  return { service, fake, clock };
}

describe("RoomService lobby lifecycle (F-034)", () => {
  it("generates 6-char room codes from the CSPRNG alphabet", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
      seen.add(code);
    }
    expect(seen.size).toBe(100);
  });

  it("creates a room, assigns host/slot, and builds a lobby snapshot", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    expect(created.ok).toBe(true);
    if (!created.ok || created.room === null) throw new Error("create failed");
    expect(created.room.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(created.room.run.hostId).toBe("s1");
    expect(created.room.run.players[0]).toMatchObject({
      id: "s1",
      name: "Alice",
      slot: 0,
      color: "teal",
      symbol: "circle",
      connected: true,
    });
    expect(created.room.run.phase).toBe("lobby");

    const snapshot = service.snapshotFor("s1");
    expect(snapshot).not.toBeNull();
    expect(snapshot?.phase).toBe("lobby");
    expect(snapshot?.room.code).toBe(created.room.code);
    expect(snapshot?.you.playerId).toBe("s1");
    expect(snapshot?.players).toHaveLength(1);
    expect(snapshot?.players[0]?.isHost).toBe(true);
    expect(service.roomCount).toBe(1);
  });

  it("rejects create while already in a room and invalid names", () => {
    const { service } = makeService();
    expect(service.createRoom("s1", "   ")).toMatchObject({
      ok: false,
      error: { code: "NAME_INVALID" },
    });
    expect(service.roomCount).toBe(0);
    expect(service.createRoom("s1", "Alice").ok).toBe(true);
    expect(service.createRoom("s1", "Alice")).toMatchObject({
      ok: false,
      error: { code: "ALREADY_IN_ROOM" },
    });
    expect(service.createRoom("s2", "Bob").ok).toBe(true);
    expect(service.roomCount).toBe(2);
  });

  it("enforces the active-room cap", () => {
    const { service } = makeService({ maxActiveRooms: 1 });
    expect(service.createRoom("s1", "Alice").ok).toBe(true);
    expect(service.createRoom("s2", "Bob")).toMatchObject({
      ok: false,
      error: { code: "INVALID_STATE" },
    });
  });

  it("joins rooms with case-insensitive unique names up to 4 players", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;

    expect(service.joinRoom("s2", "NOPE22", "Bob")).toMatchObject({
      ok: false,
      error: { code: "ROOM_NOT_FOUND" },
    });
    expect(service.joinRoom("s2", code, "alice")).toMatchObject({
      ok: false,
      error: { code: "NAME_TAKEN" },
    });
    expect(service.joinRoom("s2", code, "Bob").ok).toBe(true);
    expect(service.joinRoom("s3", code, "Cara").ok).toBe(true);
    expect(service.joinRoom("s4", code, "Dan").ok).toBe(true);
    expect(service.joinRoom("s5", code, "Eve")).toMatchObject({
      ok: false,
      error: { code: "ROOM_FULL" },
    });
    expect(service.getRoomForSession("s5")).toBeUndefined();

    const room = service.getRoomForSession("s2");
    expect(room?.run.players.map((p) => p.slot)).toEqual([0, 1, 2, 3]);
    expect(room?.run.players.map((p) => p.color)).toEqual(["teal", "coral", "gold", "violet"]);
    expect(service.sessionIdsInRoom(code)).toHaveLength(4);
  });

  it("rejects joins after a run has started", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    expect(service.execute("s1", { name: "game:start", payload: {} }).ok).toBe(true);
    expect(service.getRoomForSession("s1")?.run.phase).toBe("map");
    expect(service.joinRoom("s2", code, "Bob")).toMatchObject({
      ok: false,
      error: { code: "RUN_IN_PROGRESS" },
    });
    expect(service.execute("s2", { name: "game:start", payload: {} })).toMatchObject({
      ok: false,
      error: { code: "NOT_IN_ROOM" },
    });
  });

  it("migrates host to the earliest-joined connected player on kick/leave", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");
    service.joinRoom("s3", code, "Cara");

    expect(
      service.execute("s2", { name: "lobby:kick", payload: { playerId: "s3" } }),
    ).toMatchObject({
      ok: false,
      error: { code: "NOT_HOST" },
    });
    expect(service.kick("s1", "s1")).toMatchObject({
      ok: false,
      error: { code: "INVALID_OPTION" },
    });
    expect(service.kick("s1", "missing")).toMatchObject({
      ok: false,
      error: { code: "NOT_IN_ROOM" },
    });
    const kicked = service.kick("s1", "s3");
    expect(kicked.ok).toBe(true);
    expect(service.getRoomForSession("s3")).toBeUndefined();
    expect(service.snapshotFor("s3")).toBeNull();
    expect(service.getRoomForSession("s1")?.run.players.map((p) => p.id)).toEqual(["s1", "s2"]);

    expect(service.leaveRoom("s1").ok).toBe(true);
    const room = service.getRoomForSession("s2");
    expect(room?.run.hostId).toBe("s2");
    expect(room?.run.players.map((p) => p.id)).toEqual(["s2"]);
    expect(service.getRoomForSession("s1")).toBeUndefined();
  });

  it("destroys the room when the last player leaves and rejects leave outside lobby/results", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");

    service.execute("s1", { name: "game:start", payload: {} });
    expect(service.leaveRoom("s1")).toMatchObject({
      ok: false,
      error: { code: "INVALID_PHASE" },
    });

    const second = makeService();
    second.service.createRoom("s1", "Alice");
    expect(second.service.leaveRoom("s1").ok).toBe(true);
    expect(second.service.roomCount).toBe(0);
    expect(second.service.getRoomForSession("s1")).toBeUndefined();
  });

  it("migrates host immediately on disconnect and keeps host after reconnect", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");

    const room = service.disconnectSession("s1");
    expect(room?.run.players.find((p) => p.id === "s1")?.connected).toBe(false);
    expect(room?.run.hostId).toBe("s2");
    expect(service.snapshotFor("s1")?.players.find((p) => p.id === "s2")?.isHost).toBe(true);

    const reconnected = service.connectSession("s1");
    expect(reconnected?.run.players.find((p) => p.id === "s1")?.connected).toBe(true);
    expect(reconnected?.run.hostId).toBe("s2");
    expect(reconnected?.run.inputEpoch).toBe(1);
  });

  it("removes disconnected lobby players after the 60 s grace", () => {
    const { service, fake } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");
    service.disconnectSession("s2");

    fake.advance(59_999);
    expect(service.getRoomForSession("s2")?.run.players.map((p) => p.id)).toEqual(["s1", "s2"]);
    fake.advance(1);
    expect(service.getRoomForSession("s2")).toBeUndefined();
    expect(service.getRoomForSession("s1")?.run.players.map((p) => p.id)).toEqual(["s1"]);
  });

  it("prunes offline lobby players on game:start and clears their membership", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");
    service.disconnectSession("s2");

    const started = service.execute("s1", { name: "game:start", payload: {} });
    expect(started.ok).toBe(true);
    const room = service.getRoomForSession("s1");
    expect(room?.run.phase).toBe("map");
    expect(room?.run.players.map((p) => p.id)).toEqual(["s1"]);
    expect(service.getRoomForSession("s2")).toBeUndefined();
    expect(service.sessionIdsInRoom(code)).toEqual(["s1"]);
  });

  it("expires idle lobby rooms after 2 hours and empty lobby rooms after 60 s", () => {
    const idle = makeService();
    idle.service.createRoom("s1", "Alice");
    idle.fake.advance(2 * 60 * 60 * 1000 - 1);
    expect(idle.service.roomCount).toBe(1);
    idle.fake.advance(1);
    expect(idle.service.roomCount).toBe(0);
    expect(idle.service.getRoomForSession("s1")).toBeUndefined();

    const empty = makeService();
    empty.service.createRoom("s1", "Alice");
    empty.service.disconnectSession("s1");
    empty.fake.advance(60_000 + 59_999);
    expect(empty.service.roomCount).toBe(1);
    empty.fake.advance(1);
    expect(empty.service.roomCount).toBe(0);
  });

  it("rebuilds membership if a previously offline player reconnects before removal", () => {
    const { service } = makeService();
    const created = service.createRoom("s1", "Alice");
    if (!created.ok || created.room === null) throw new Error("create failed");
    const code = created.room.code;
    service.joinRoom("s2", code, "Bob");
    service.disconnectSession("s2");
    expect(service.connectSession("s2")?.run.players.find((p) => p.id === "s2")?.connected).toBe(
      true,
    );
    expect(service.connectSession("ghost")).toBeNull();
  });
});
