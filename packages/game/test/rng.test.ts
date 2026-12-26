import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createRng, hashStringToSeed, rngForStream, streamKey } from "../src/index.js";

describe("seeded PRNG", () => {
  it("locks golden hash and stream outputs", () => {
    expect(hashStringToSeed("grouperer:v1|K7M2QX|map||")).toEqual([
      2650126952, 2406120916, 1451714815, 2841638986,
    ]);
    const rng = rngForStream("K7M2QX", "map");
    expect(Array.from({ length: 6 }, () => rng.nextUint32())).toEqual([
      3602919559, 1129345581, 1613420304, 1461618901, 2339040315, 832620645,
    ]);
    const ints = createRng("grouperer-test");
    expect(Array.from({ length: 8 }, () => ints.int(10))).toEqual([5, 3, 0, 2, 6, 5, 1, 2]);
    expect(createRng("shuffle-seed").shuffle([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([
      4, 3, 7, 6, 2, 5, 8, 1,
    ]);
  });

  it("derives independent streams from the canonical key", () => {
    expect(streamKey("K7M2QX", "layout", "n1-0", 4)).toBe("grouperer:v1|K7M2QX|layout|n1-0|4");
    expect(streamKey("K7M2QX", "map")).toBe("grouperer:v1|K7M2QX|map||");

    const first = (rng: ReturnType<typeof createRng>): number => rng.nextUint32();
    expect(first(rngForStream("K7M2QX", "map"))).not.toBe(first(rngForStream("K7M2QX", "names")));
    expect(first(rngForStream("K7M2QX", "layout", "n1-0", 2))).not.toBe(
      first(rngForStream("K7M2QX", "layout", "n1-0", 4)),
    );
    expect(first(rngForStream("K7M2QX", "reward", "n1-0"))).not.toBe(
      first(rngForStream("K7M2QX", "reward", "n2-0")),
    );
  });

  it("returns uint32 and float values in range", () => {
    const rng = createRng("ranges");
    for (let i = 0; i < 200; i += 1) {
      const u = rng.nextUint32();
      expect(Number.isInteger(u) && u >= 0 && u < 2 ** 32).toBe(true);
      const f = rng.nextFloat();
      expect(f >= 0 && f < 1).toBe(true);
      for (const max of [1, 2, 3, 7, 31, 100]) {
        const n = rng.int(max);
        expect(Number.isInteger(n) && n >= 0 && n < max).toBe(true);
      }
      const r = rng.range(-2.5, 3.5);
      expect(r >= -2.5 && r <= 3.5).toBe(true);
    }
  });

  it("supports pick, shuffle and weightedPick deterministically", () => {
    const rng = createRng("weighted");
    const outcomes = ["a", "b", "c"] as const;
    const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 600; i += 1) {
      const picked = rng.weightedPick(outcomes, (x) => (x === "a" ? 1 : x === "b" ? 2 : 3));
      counts[picked] = (counts[picked] ?? 0) + 1;
    }
    expect(counts.a).toBeGreaterThan(70);
    expect(counts.a).toBeLessThan(130);
    expect(counts.b).toBeGreaterThan(160);
    expect(counts.b).toBeLessThan(240);
    expect(counts.c).toBeGreaterThan(260);
    expect(counts.c).toBeLessThan(340);

    expect(rng.pick(["only"])).toBe("only");
    const items = Array.from({ length: 20 }, (_, i) => i);
    const shuffled = rng.shuffle(items);
    expect([...shuffled].sort((x, y) => x - y)).toEqual(items);
    expect(items).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect(rng.weightedPick(["zero", "yes"], (x) => (x === "zero" ? 0 : 1))).toBe("yes");
  });

  it("rejects invalid arguments", () => {
    const rng = createRng("errors");
    for (const bad of [0, -1, 1.5, 2 ** 32 + 1, Number.NaN]) {
      expect(() => rng.int(bad)).toThrow(RangeError);
    }
    expect(() => rng.range(2, 1)).toThrow(RangeError);
    expect(() => rng.pick([])).toThrow(RangeError);
    expect(() => rng.weightedPick([], () => 1)).toThrow(RangeError);
    expect(() => rng.weightedPick(["x"], () => 0)).toThrow(RangeError);
    expect(() => rng.weightedPick(["x"], () => -1)).toThrow(RangeError);
    expect(() => rng.weightedPick(["x"], () => Number.NaN)).toThrow(RangeError);
  });

  it("is deterministic for arbitrary seeds", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (seed) => {
        const a = createRng(seed);
        const b = createRng(seed);
        const left = Array.from({ length: 32 }, () => [a.nextUint32(), a.int(7), a.nextFloat()]);
        const right = Array.from({ length: 32 }, () => [b.nextUint32(), b.int(7), b.nextFloat()]);
        expect(left).toEqual(right);
      }),
      { numRuns: 200 },
    );
  });
});
