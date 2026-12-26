import { describe, expect, it } from "vitest";
import {
  canonicalStringify,
  DEFAULT_MAX_ACCUMULATOR_MS,
  DEFAULT_MAX_TICKS_PER_WAKE,
  DEFAULT_TICK_MS,
  FakeClock,
  fnv1a32,
  hashText,
  hashValue,
  ManualScheduler,
  TickAccumulator,
} from "../src/index.js";
import { formatSeed, NAMED_SEEDS, namedSeed } from "./fixtures/seeds.js";

describe("FakeClock", () => {
  it("starts at the given time and only moves on advance", () => {
    const clock = new FakeClock(1000);
    expect(clock.now()).toBe(1000);
    clock.advance(250);
    expect(clock.now()).toBe(1250);
    clock.advance(0);
    expect(clock.now()).toBe(1250);
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
  });

  it("fires timeouts at their due time in due-time then id order", () => {
    const clock = new FakeClock(0);
    const log: string[] = [];
    clock.setTimeout(() => log.push(`b@${clock.now()}`), 100);
    clock.setTimeout(() => log.push(`a@${clock.now()}`), 50);
    clock.setTimeout(() => log.push(`c@${clock.now()}`), 50);
    clock.advance(75);
    expect(log).toEqual(["a@50", "c@50"]);
    expect(clock.now()).toBe(75);
    clock.advance(25);
    expect(log).toEqual(["a@50", "c@50", "b@100"]);
    expect(clock.pendingCount()).toBe(0);
  });

  it("runs zero-delay timers on the next advance (including advance(0))", () => {
    const clock = new FakeClock(10);
    const log: number[] = [];
    clock.setTimeout(() => log.push(clock.now()), 0);
    clock.setTimeout(() => log.push(clock.now()), -5);
    expect(log).toEqual([]);
    clock.advance(0);
    expect(log).toEqual([10, 10]);
  });

  it("allows canceling timers before they fire and inside callbacks", () => {
    const clock = new FakeClock(0);
    const log: string[] = [];
    const cancelled = clock.setTimeout(() => log.push("never"), 20);
    clock.clearTimeout(cancelled);
    clock.clearTimeout(999);
    const first = clock.setInterval(() => {
      log.push(`tick@${clock.now()}`);
      if (clock.now() >= 100) clock.clearInterval(first);
    }, 50);
    clock.advance(250);
    expect(log).toEqual(["tick@50", "tick@100"]);
    expect(clock.pendingCount()).toBe(0);
  });

  it("reschedules intervals from their due time and runs timers scheduled by callbacks", () => {
    const clock = new FakeClock(0);
    const log: string[] = [];
    const id = clock.setInterval(() => {
      log.push(`i@${clock.now()}`);
      if (clock.now() === 100) {
        clock.setTimeout(() => log.push(`nested@${clock.now()}`), 25);
      }
    }, 50);
    clock.advance(200);
    clock.clearInterval(id);
    expect(log).toEqual(["i@50", "i@100", "nested@125", "i@150", "i@200"]);
    clock.advance(500);
    expect(log).toHaveLength(5);
  });

  it("rejects non-positive intervals and non-finite start times", () => {
    const clock = new FakeClock(0);
    expect(() => clock.setInterval(() => {}, 0)).toThrow(RangeError);
    expect(() => clock.setInterval(() => {}, -10)).toThrow(RangeError);
    expect(() => new FakeClock(Number.NaN)).toThrow(RangeError);
  });

  it("leaves timers scheduled past the advance target pending", () => {
    const clock = new FakeClock(0);
    const log: number[] = [];
    clock.setTimeout(() => log.push(clock.now()), 100);
    clock.advance(99);
    expect(log).toEqual([]);
    expect(clock.pendingCount()).toBe(1);
    clock.advance(1);
    expect(log).toEqual([100]);
  });
});

describe("TickAccumulator and ManualScheduler", () => {
  it("uses the C8 defaults (50 ms tick, 250 ms cap, 5 ticks/wake)", () => {
    expect(DEFAULT_TICK_MS).toBe(50);
    expect(DEFAULT_MAX_ACCUMULATOR_MS).toBe(250);
    expect(DEFAULT_MAX_TICKS_PER_WAKE).toBe(5);
  });

  it("drives exact 20 Hz ticks and carries sub-tick remainders", () => {
    const log: number[] = [];
    const scheduler = new ManualScheduler((tick) => log.push(tick));
    expect(scheduler.advance(25)).toBe(0);
    expect(scheduler.pendingAccumulatorMs).toBe(25);
    expect(scheduler.advance(25)).toBe(1);
    expect(scheduler.advance(100)).toBe(2);
    expect(log).toEqual([0, 1, 2]);
    expect(scheduler.advance(0)).toBe(0);
    expect(scheduler.totalTicks).toBe(3);
    expect(scheduler.wakes).toBe(4);
    expect(scheduler.now()).toBe(150);
    expect(scheduler.catchupDroppedMs).toBe(0);
  });

  it("steps exact ticks with stepTicks and validates inputs", () => {
    const ticks: number[] = [];
    const scheduler = new ManualScheduler((tick) => ticks.push(tick));
    expect(scheduler.stepTicks(4)).toBe(4);
    expect(ticks).toEqual([0, 1, 2, 3]);
    expect(scheduler.now()).toBe(200);
    expect(scheduler.catchupDroppedMs).toBe(0);
    expect(() => scheduler.advance(-1)).toThrow(RangeError);
    expect(() => scheduler.advance(Number.NaN)).toThrow(RangeError);
    expect(() => scheduler.stepTicks(1.5)).toThrow(RangeError);
    expect(() => scheduler.stepTicks(-1)).toThrow(RangeError);
  });

  it("caps a slow wake at 5 ticks / 250 ms and reports catch-up drops", () => {
    const ticks: number[] = [];
    const dropped: Array<[number, number]> = [];
    const scheduler = new ManualScheduler((tick) => ticks.push(tick), {
      onCatchupDropped: (ms, droppedTicks) => dropped.push([ms, droppedTicks]),
    });
    expect(scheduler.advance(600)).toBe(5);
    expect(ticks).toEqual([0, 1, 2, 3, 4]);
    expect(dropped).toEqual([[350, 7]]);
    expect(scheduler.catchupDroppedMs).toBe(350);
    expect(scheduler.catchupDroppedTicks).toBe(7);
    expect(scheduler.pendingAccumulatorMs).toBe(0);
    // The next on-time wake behaves normally.
    expect(scheduler.advance(50)).toBe(1);
    expect(ticks).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("accounts for sub-tick remainder in the catch-up cap", () => {
    const scheduler = new ManualScheduler(() => {});
    scheduler.advance(25);
    expect(scheduler.advance(600)).toBe(5);
    expect(scheduler.catchupDroppedMs).toBe(375);
    expect(scheduler.catchupDroppedTicks).toBe(7);
    expect(scheduler.pendingAccumulatorMs).toBe(0);
  });

  it("drops overflow ticks when maxTicksPerWake is the limiting cap", () => {
    const ticks: number[] = [];
    const dropped: Array<[number, number]> = [];
    const scheduler = new ManualScheduler((tick) => ticks.push(tick), {
      maxTicksPerWake: 3,
      onCatchupDropped: (ms, droppedTicks) => dropped.push([ms, droppedTicks]),
    });
    expect(scheduler.advance(500)).toBe(3);
    expect(ticks).toEqual([0, 1, 2]);
    expect(dropped).toEqual([[350, 7]]);
    expect(scheduler.pendingAccumulatorMs).toBe(0);
    // Overflow was dropped, not banked: only one new tick after 50 ms.
    expect(scheduler.advance(50)).toBe(1);
    expect(ticks).toEqual([0, 1, 2, 3]);
  });

  it("keeps sub-tick remainders after catch-up and supports custom tick sizes", () => {
    const scheduler = new ManualScheduler(() => {}, {
      tickMs: 40,
      maxAccumulatorMs: 120,
      maxTicksPerWake: 3,
    });
    expect(scheduler.advance(100)).toBe(2); // 80 ms -> 2 ticks, 20 ms remainder
    expect(scheduler.pendingAccumulatorMs).toBe(20);
    expect(scheduler.advance(20)).toBe(1);
    expect(scheduler.advance(500)).toBe(3); // capped 120 -> 3 ticks
    expect(scheduler.catchupDroppedMs).toBe(380); // raw 500 - capped 120
    expect(scheduler.catchupDroppedTicks).toBe(9);
  });

  it("first wake at the start time runs no ticks, mirroring a fresh accumulator", () => {
    const acc = new TickAccumulator(1000, { onTick: () => {} });
    expect(acc.wake(1000).ticks).toBe(0);
    expect(acc.wake(1050).ticks).toBe(1);
    expect(acc.wake(1100).ticks).toBe(1);
    expect(acc.totalTicksRun).toBe(2);
  });

  it("works when driven by FakeClock interval wakes (RoomRunner shape)", () => {
    const clock = new FakeClock(0);
    const ticks: number[] = [];
    const scheduler = new ManualScheduler((tick) => ticks.push(tick));
    const id = clock.setInterval(() => {
      scheduler.advance(clock.now() - scheduler.now());
    }, 50);
    clock.advance(400);
    expect(ticks).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(scheduler.catchupDroppedMs).toBe(0);
    clock.clearInterval(id);
    clock.advance(500);
    expect(ticks).toHaveLength(8);
  });
});

describe("golden hash helper", () => {
  it("canonicalizes object keys, arrays, undefined, and special numbers deterministically", () => {
    expect(canonicalStringify({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe(
      '{"a":[2,{"c":3,"d":4}],"b":1}',
    );
    expect(canonicalStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
    expect(canonicalStringify([1, undefined, 2])).toBe("[1,null,2]");
    expect(canonicalStringify(-0)).toBe("0");
    expect(canonicalStringify({ x: Number.NaN, y: Number.POSITIVE_INFINITY })).toBe(
      '{"x":"NaN","y":"Infinity"}',
    );
    expect(canonicalStringify("text")).toBe('"text"');
    expect(canonicalStringify(null)).toBe("null");
    expect(hashValue({ a: 1, b: [2, 3] })).toBe(hashValue({ b: [2, 3], a: 1 }));
    expect(hashValue([1, 2])).not.toBe(hashValue([2, 1]));
    expect(hashValue({ a: 1 })).not.toBe(hashValue({ a: 2 }));
  });

  it("throws on circular structures", () => {
    const obj: Record<string, unknown> = { a: 1 };
    obj.self = obj;
    expect(() => canonicalStringify(obj)).toThrow(/circular/);
  });

  it("computes FNV-1a 32-bit hashes as 8-char lowercase hex", () => {
    expect(fnv1a32("")).toBe(2_166_136_261);
    expect(hashText("")).toBe("811c9dc5");
    expect(hashText("hello")).toBe("4f9f2cab");
    expect(hashText("grouperer")).toMatch(/^[0-9a-f]{8}$/);
    expect(hashText("a")).not.toBe(hashText("b"));
  });

  it("locks golden hashes for representative state structures", () => {
    expect(hashValue({ hp: 100, x: 1.5, z: -2.25, ids: [1, 2, 3] })).toBe("98fa8882");
    expect(hashValue({ seed: "K7M2QX", stream: "map", nodes: [] })).toBe("5381b4d5");
    expect(hashValue([{ tick: 0, state: "intro" }])).toBe("345bcdad");
  });
});

describe("named seed fixtures", () => {
  it("lists valid unique 6-character seeds from the server alphabet", () => {
    expect(NAMED_SEEDS.length).toBeGreaterThanOrEqual(4);
    const names = new Set<string>();
    const seeds = new Set<string>();
    for (const entry of NAMED_SEEDS) {
      expect(names.has(entry.name)).toBe(false);
      names.add(entry.name);
      expect(seeds.has(entry.seed)).toBe(false);
      seeds.add(entry.seed);
      expect(entry.seed).toHaveLength(6);
      expect(entry.seed).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
      expect(entry.playerCount).toBeGreaterThanOrEqual(1);
      expect(entry.playerCount).toBeLessThanOrEqual(4);
      expect(formatSeed(entry.seed)).toBe(`GRP-${entry.seed}`);
    }
    expect(namedSeed("typical").playerCount).toBe(2);
    expect(namedSeed("fourPlayerBoss").playerCount).toBe(4);
    expect(() => namedSeed("missing")).toThrow(/unknown named seed/);
  });
});
