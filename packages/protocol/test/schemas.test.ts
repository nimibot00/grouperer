import { describe, expect, it } from "vitest";
import {
  AckSchema,
  createEmptyPlayerStats,
  createEmptyTeamStats,
  errorPayload,
  fail,
  GameEventsSchema,
  GameFrameSchema,
  ok,
  ProtocolErrorSchema,
  RoomSnapshotSchema,
} from "../src/index.js";

const validFrame = {
  e: 0,
  t: 42,
  a: 7,
  s: "active" as const,
  o: { k: "attack" as const, wave: 1, wavesTotal: 2, alive: 3, pending: 2 },
  p: [[1, 0.5, -2.25, 0, -1, 100, 100, 0, 0, 0, 0, 0]],
  n: [[100, 1, 3, -4, 0, 1, 30, 30, 0, 0, 0]],
  b: [[1, 0, 1.5, -1.5, 0, 7, 80]],
};

const validSnapshot = {
  v: 1,
  serverNow: 1_800_000_000_000,
  phase: "lobby" as const,
  room: { code: "K7M2QX", hostId: "p1", maxPlayers: 4 as const },
  you: { playerId: "p1" },
  players: [
    {
      id: "p1",
      name: "Ana",
      color: "teal" as const,
      symbol: "circle" as const,
      isHost: true,
      connected: true,
    },
  ],
};

describe("errors and acks", () => {
  it("builds protocol errors and acks", () => {
    expect(errorPayload("ROOM_FULL")).toEqual({
      code: "ROOM_FULL",
      message: "That room already has four Grouperers.",
    });
    expect(ProtocolErrorSchema.safeParse(errorPayload("NOT_HOST", "custom")).success).toBe(true);
    expect(fail("INVALID_STATE").ok).toBe(false);
    expect(ok()).toEqual({ ok: true });
    expect(ok({ value: 1 })).toEqual({ ok: true, data: { value: 1 } });
    expect(AckSchema.safeParse(ok()).success).toBe(true);
    expect(AckSchema.safeParse(fail("NOT_HOST")).success).toBe(true);
    expect(AckSchema.safeParse({ ok: true, error: errorPayload("NOT_HOST") }).success).toBe(false);
  });
});

describe("RoomSnapshotSchema", () => {
  it("accepts a minimal lobby snapshot", () => {
    expect(RoomSnapshotSchema.parse(validSnapshot)).toEqual(validSnapshot);
  });

  it("accepts a room snapshot with scene, vote and results views", () => {
    const snapshot = {
      ...validSnapshot,
      v: 2,
      phase: "room" as const,
      run: {
        seed: "K7M2QX",
        currentNodeId: "n1-0",
        clearedNodeIds: [],
        boons: [{ id: "hot_hands", tier: 1 }],
        roomsCleared: 0,
        elapsedMs: 1200,
      },
      roomMeta: {
        nodeId: "n1-0",
        type: "attack" as const,
        title: "The Slightly Haunted Pantry",
        roomPhase: "active" as const,
        objectiveText: "Clear the room.",
        playerCount: 1,
      },
      roomScene: {
        archetype: "open" as const,
        halfW: 11,
        halfD: 8,
        staticCircles: [{ x: 0, z: 0, r: 1.1, kind: "hearth" as const }],
        portals: [{ x: 2, z: -6 }],
        playerSpawns: [
          { x: -8, z: 5.8 },
          { x: -2.67, z: 5.8 },
          { x: 2.67, z: 5.8 },
          { x: 8, z: 5.8 },
        ],
        objectiveKind: "puzzle_ember" as const,
      },
      vote: {
        id: "reward:n1-0",
        kind: "reward" as const,
        options: [
          {
            id: "nanny_lantern",
            label: "Nanny Lantern",
            rarity: "rare" as const,
            tierBefore: 0,
            tierAfter: 1,
            description: "…",
          },
          { id: "hot_hands", label: "Hot Hands", rarity: "common" as const },
        ],
        votes: { p1: "hot_hands" },
        yourVote: "hot_hands",
        deadlineMs: 1_800_000_020_000,
        connectedCount: 1,
      },
      results: {
        outcome: "victory" as const,
        reason: "boss_defeated" as const,
        durationMs: 800_000,
        roomsCleared: 6,
        seed: "K7M2QX",
        boons: [{ id: "hot_hands", tier: 1 }],
        team: createEmptyTeamStats(),
        players: [
          {
            playerId: "p1",
            name: "Ana",
            color: "teal" as const,
            symbol: "circle" as const,
            stats: createEmptyPlayerStats(),
            awards: [{ id: "wall_inspector", title: "Wall Inspector", quip: "Bonk." }],
          },
        ],
      },
    };
    expect(RoomSnapshotSchema.safeParse(snapshot).success).toBe(true);
  });

  it("rejects unknown fields and over-capacity rooms", () => {
    expect(RoomSnapshotSchema.safeParse({ ...validSnapshot, extra: true }).success).toBe(false);
    expect(
      RoomSnapshotSchema.safeParse({
        ...validSnapshot,
        room: { ...validSnapshot.room, maxPlayers: 5 },
      }).success,
    ).toBe(false);
    expect(
      RoomSnapshotSchema.safeParse({
        ...validSnapshot,
        players: Array(5).fill(validSnapshot.players[0]),
      }).success,
    ).toBe(false);
  });
});

describe("GameFrameSchema", () => {
  it("accepts valid frames and all objective variants", () => {
    expect(GameFrameSchema.parse(validFrame)).toEqual(validFrame);
    const variants = [
      { k: "defend", timerTicks: 120, hearth: [0, 0, 180, 180] },
      {
        k: "rune",
        seq: ["moon", "leaf", "eye"],
        activeIndex: 1,
        pads: [[1, 2, "moon", 1, 0]],
      },
      {
        k: "ember",
        sockets: [[0, 4, 4, "moon", 0]],
        embers: [[0, 0, 0, -1, 0, 0, 0]],
      },
      {
        k: "ember",
        sockets: [[0, 4, 4, "moon", 1]],
        embers: [],
      },
      { k: "elite", eliteKind: "bully" },
      { k: "boss", phase: 2 },
    ];
    for (const o of variants) {
      expect(GameFrameSchema.safeParse({ ...validFrame, o }).success).toBe(true);
    }
  });

  it("rejects unknown keys, invalid status and over-cap arrays", () => {
    expect(GameFrameSchema.safeParse({ ...validFrame, extra: 1 }).success).toBe(false);
    expect(GameFrameSchema.safeParse({ ...validFrame, a: -2 }).success).toBe(false);
    const badPlayer = [[1, 0, 0, 0, -1, 100, 100, 3, 0, 0, 0, 0]];
    expect(GameFrameSchema.safeParse({ ...validFrame, p: badPlayer }).success).toBe(false);
    expect(
      GameFrameSchema.safeParse({ ...validFrame, p: Array(5).fill(validFrame.p[0]) }).success,
    ).toBe(false);
    expect(
      GameFrameSchema.safeParse({ ...validFrame, n: Array(41).fill(validFrame.n[0]) }).success,
    ).toBe(false);
    expect(
      GameFrameSchema.safeParse({ ...validFrame, b: Array(65).fill(validFrame.b[0]) }).success,
    ).toBe(false);
  });
});

describe("GameEventsSchema", () => {
  it("accepts known event tuples and enforces batch limits", () => {
    const batch = {
      e: 0,
      t: 10,
      ev: [
        ["hit", 1, 2],
        ["beam", { from: [0, 0] }],
      ],
    };
    expect(GameEventsSchema.safeParse(batch).success).toBe(true);
    expect(GameEventsSchema.safeParse({ ...batch, ev: [["not_an_event"]] }).success).toBe(false);
    expect(GameEventsSchema.safeParse({ ...batch, ev: Array(129).fill(["dash", 1]) }).success).toBe(
      false,
    );
    expect(GameEventsSchema.safeParse({ ...batch, extra: 1 }).success).toBe(false);
  });
});
