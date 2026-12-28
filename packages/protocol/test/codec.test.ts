import { describe, expect, it } from "vitest";
import {
  decodeEvents,
  decodeFrame,
  decodeSnapshot,
  ENEMY_FLAG_BITS,
  ENEMY_FSM_CODES,
  ENEMY_KIND_CODES,
  encodeEvents,
  encodeFrame,
  encodeSnapshot,
  type GameEvents,
  GameEventsSchema,
  type GameFrame,
  GameFrameSchema,
  isStaleSnapshot,
  PLAYER_FLAG_BITS,
  PLAYER_STATUS_CODES,
  PROJECTILE_KIND_CODES,
  shouldApplySnapshot,
} from "../src/index.js";

const validFrame: GameFrame = {
  e: 3,
  t: 42,
  a: 7,
  s: "active",
  o: { k: "attack", wave: 1, wavesTotal: 2, alive: 3, pending: 2 },
  p: [[1, 0.5, -2.25, 0, -1, 100, 100, 0, 0, 0, 0, 0]],
  n: [[100, 1, 3, -4, 0, 1, 30, 30, 0, 0, 0]],
  b: [[1, 0, 1.5, -1.5, 0, 7, 80]],
};

const validEvents: GameEvents = {
  e: 2,
  t: 15,
  ev: [
    ["dash", 1, 0, 0],
    ["spawn", 100, 1, 3, -4, 0],
  ],
};

function worstCaseRuneFrame(): GameFrame {
  return {
    e: 99,
    t: 99_999,
    a: 999,
    s: "active",
    o: {
      k: "rune",
      seq: ["moon", "leaf", "eye", "key"],
      activeIndex: 3,
      pads: Array.from({ length: 5 }, (_, index) => [-13.99 + index, -9.99 + index, "moon", 1, 12]),
    },
    p: Array.from({ length: 4 }, (_, index) => [
      index + 1,
      -13.99 + index,
      -9.99,
      -0.99,
      0.99,
      1000,
      1000,
      2,
      127,
      99,
      99,
      499,
    ]),
    n: Array.from({ length: 40 }, (_, index) => [
      100 + index,
      7,
      -13.99,
      -9.99,
      -0.99,
      0.99,
      3200,
      3200,
      14,
      999,
      7,
    ]),
    b: Array.from({ length: 64 }, (_, index) => [index + 1, 3, -13.99, -9.99, -19.99, 19.99, 999]),
  };
}

function worstCaseEmberFrame(): GameFrame {
  return {
    ...worstCaseRuneFrame(),
    o: {
      k: "ember",
      sockets: Array.from({ length: 3 }, (_, index) => [index, -13.99 + index, -9.99, "moon", 1]),
      embers: Array.from({ length: 3 }, (_, index) => [
        index,
        -13.99 + index,
        -9.99,
        index + 1,
        index,
        12,
        7,
      ]),
    },
  };
}

describe("protocol frame/event/snapshot codecs", () => {
  it("round-trips compact frames, event batches, and snapshots", () => {
    const encoded = encodeFrame(validFrame);
    expect(decodeFrame(encoded)).toEqual(validFrame);
    expect(GameFrameSchema.parse(JSON.parse(encoded))).toEqual(validFrame);
    expect(decodeFrame(encodeFrame(worstCaseRuneFrame()))).toEqual(worstCaseRuneFrame());

    const events: GameEvents = { e: validEvents.e, t: validEvents.t, ev: [...validEvents.ev] };
    const encodedEvents = encodeEvents(events);
    expect(decodeEvents(encodedEvents)).toEqual(events);
    expect(GameEventsSchema.safeParse(decodeEvents(encodedEvents)).success).toBe(true);

    const snapshot = {
      v: 4,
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
    const encodedSnapshot = encodeSnapshot(snapshot);
    expect(decodeSnapshot(encodedSnapshot)).toEqual(snapshot);
  });

  it("rejects malformed codec input and invalid shapes", () => {
    expect(() => decodeFrame("{not json")).toThrow();
    expect(() => decodeEvents("nope")).toThrow();
    expect(() => decodeSnapshot("[1,2,3]")).toThrow();
    expect(() => encodeFrame({ ...validFrame, a: -2 } as unknown as GameFrame)).toThrow();
    expect(() =>
      encodeEvents({ e: 0, t: 0, ev: Array.from({ length: 129 }, () => ["dash", 1]) } as never),
    ).toThrow();
  });

  it("keeps worst-case frames within the 6 KB budget (4p/40e/64p, rune and ember objectives)", () => {
    const rune = encodeFrame(worstCaseRuneFrame());
    const ember = encodeFrame(worstCaseEmberFrame());
    const runeBytes = new TextEncoder().encode(rune).length;
    const emberBytes = new TextEncoder().encode(ember).length;
    expect(runeBytes).toBeLessThanOrEqual(6144);
    expect(emberBytes).toBeLessThanOrEqual(6144);
  });

  it("ignores stale snapshots by version", () => {
    expect(shouldApplySnapshot(null, 0)).toBe(true);
    expect(shouldApplySnapshot(0, 1)).toBe(true);
    expect(shouldApplySnapshot(1, 1)).toBe(false);
    expect(shouldApplySnapshot(3, 2)).toBe(false);
    expect(shouldApplySnapshot(3, Number.NaN)).toBe(false);
    expect(isStaleSnapshot(null, 1)).toBe(false);
    expect(isStaleSnapshot(2, 2)).toBe(true);
    expect(isStaleSnapshot(2, 1)).toBe(true);
  });

  it("locks the compact frame numeric code tables", () => {
    expect(ENEMY_KIND_CODES).toEqual({
      gloomling: 1,
      skitter: 2,
      spitter: 3,
      bulwark: 4,
      big_bully: 5,
      big_roller: 6,
      long_night: 7,
    });
    expect(ENEMY_FSM_CODES).toEqual({
      approach: 0,
      windup: 1,
      recover: 2,
      slam_windup: 3,
      slam_recover: 4,
      charge_windup: 5,
      charging: 6,
      charge_recover: 7,
      stunned: 8,
      rolling: 9,
      stopped: 10,
      stomp_windup: 11,
      volley_windup: 12,
      shockwave_windup: 13,
      shockwave_active: 14,
    });
    expect(PROJECTILE_KIND_CODES).toEqual({ spitter: 1, roller: 2, boss: 3 });
    expect(PLAYER_STATUS_CODES).toEqual({ up: 0, down: 1, out: 2 });
    expect(PLAYER_FLAG_BITS).toEqual({
      braced: 1,
      dashing: 2,
      invulnerable: 4,
      carryingEmber: 8,
      channeling: 16,
      rechannelLock: 32,
      out: 64,
    });
    expect(ENEMY_FLAG_BITS).toEqual({ launched: 1, invulnerable: 2, stunned: 4 });
  });
});
