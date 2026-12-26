/**
 * Pure seeded PRNG for deterministic generation and tests (C5 section 1).
 * Server-only; never use Math.random() for gameplay or generation.
 */

export type SeedState = readonly [number, number, number, number];

export interface Rng {
  /** Next raw uint32 in [0, 2^32). */
  nextUint32(): number;
  /** Next float in [0, 1). */
  nextFloat(): number;
  /** Uniform integer in [0, maxExclusive), unbiased via rejection sampling. */
  int(maxExclusive: number): number;
  /** Float in [min, max). */
  range(min: number, max: number): number;
  /** Pick one item uniformly; throws on empty input. */
  pick<T>(items: readonly T[]): T;
  /** Return a new Fisher-Yates shuffled copy. */
  shuffle<T>(items: readonly T[]): T[];
  /** Pick one item with probability proportional to its positive weight. */
  weightedPick<T>(items: readonly T[], weightOf: (item: T) => number): T;
}

const UINT32_RANGE = 4_294_967_296;

/** cyrb128 string hash -> four uint32 seed words. */
export function hashStringToSeed(input: string): [number, number, number, number] {
  let h1 = 1_779_033_703;
  let h2 = 3_144_134_277;
  let h3 = 1_013_904_242;
  let h4 = 2_773_480_762;
  for (let i = 0; i < input.length; i += 1) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597_399_067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2_869_860_233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951_274_213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2_716_044_179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597_399_067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2_869_860_233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951_274_213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2_716_044_179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Build a stream key per C5 section 1.1. */
export function streamKey(
  runSeed: string,
  stream: string,
  nodeId = "",
  playerCount?: number,
): string {
  return `grouperer:v1|${runSeed}|${stream}|${nodeId}|${playerCount ?? ""}`;
}

export function createRng(seed: string | SeedState): Rng {
  const words = typeof seed === "string" ? hashStringToSeed(seed) : seed;
  let a = words[0] | 0;
  let b = words[1] | 0;
  let c = words[2] | 0;
  let d = words[3] | 0;

  // sfc32 (Small Fast Counter PRNG), 32-bit state.
  const nextUint32 = (): number => {
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const out = (t + d) | 0;
    c = (c + out) | 0;
    return out >>> 0;
  };

  const nextFloat = (): number => nextUint32() / UINT32_RANGE;

  const int = (maxExclusive: number): number => {
    if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > UINT32_RANGE) {
      throw new RangeError(
        `int(maxExclusive) requires an integer in [1, 2^32], got ${maxExclusive}`,
      );
    }
    const limit = Math.floor(UINT32_RANGE / maxExclusive) * maxExclusive;
    for (;;) {
      const value = nextUint32();
      if (value < limit) return value % maxExclusive;
    }
  };

  const range = (min: number, max: number): number => {
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      throw new RangeError(`range(min, max) requires finite min <= max, got ${min}, ${max}`);
    }
    return min + nextFloat() * (max - min);
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new RangeError("pick() requires a non-empty array");
    const item = items[int(items.length)];
    if (item === undefined) throw new RangeError("pick() index out of range");
    return item;
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(i + 1);
      const aItem = copy[i];
      const bItem = copy[j];
      if (aItem === undefined || bItem === undefined) continue;
      copy[i] = bItem;
      copy[j] = aItem;
    }
    return copy;
  };

  const weightedPick = <T>(items: readonly T[], weightOf: (item: T) => number): T => {
    if (items.length === 0) throw new RangeError("weightedPick() requires a non-empty array");
    const weights = items.map((item) => {
      const weight = weightOf(item);
      if (!Number.isFinite(weight) || weight < 0) {
        throw new RangeError(`weightedPick() weights must be finite and >= 0, got ${weight}`);
      }
      return weight;
    });
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total <= 0) throw new RangeError("weightedPick() requires at least one positive weight");
    const target = nextFloat() * total;
    let cumulative = 0;
    let lastPositive: T | undefined;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const weight = weights[i] ?? 0;
      if (item === undefined || weight <= 0) continue;
      lastPositive = item;
      cumulative += weight;
      if (target < cumulative) return item;
    }
    if (lastPositive === undefined) throw new RangeError("weightedPick() no positive weight");
    return lastPositive;
  };

  return { nextUint32, nextFloat, int, range, pick, shuffle, weightedPick };
}

/** Create the independent RNG stream for a generator/system per C5 section 1.1. */
export function rngForStream(
  runSeed: string,
  stream: string,
  nodeId = "",
  playerCount?: number,
): Rng {
  return createRng(streamKey(runSeed, stream, nodeId, playerCount));
}
