import { describe, expect, it } from "vitest";
import { generateMapDetailed, hashValue, validateMap } from "../../src/index.js";
import { NAMED_SEEDS } from "../fixtures/seeds.js";

const SEED_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function makeSixCharSeed(index: number): string {
  let value = index;
  let seed = "";
  for (let i = 0; i < 6; i += 1) {
    seed = `${SEED_ALPHABET[value % SEED_ALPHABET.length] ?? "A"}${seed}`;
    value = Math.floor(value / SEED_ALPHABET.length);
  }
  return seed;
}

describe("map generator 200-seed batch", () => {
  it("passes 200 seeds with zero fallbacks and zero validation failures", () => {
    const widthHistogram = new Map<string, number>();
    const typeHistogram = new Map<string, number>();
    const pathCountHistogram = new Map<number, number>();
    let totalPaths = 0;

    for (let i = 0; i < 200; i += 1) {
      const seed = makeSixCharSeed(1000 + i);
      const logs: unknown[] = [];
      const result = generateMapDetailed(seed, { onLog: (entry) => logs.push(entry) });
      expect(result.fallbackUsed, `seed ${seed}`).toBe(false);
      expect(logs).toEqual([]);
      const errors = validateMap(result.map);
      expect(errors, `seed ${seed}`).toEqual([]);
      expect(result.map.layers).toHaveLength(6);

      const widths = result.map.layers.map((layer) => layer.length);
      const widthKey = `${widths[0]}-${widths[1]}-${widths[2]}`;
      widthHistogram.set(widthKey, (widthHistogram.get(widthKey) ?? 0) + 1);
      for (let layer = 0; layer < 4; layer += 1) {
        for (const node of result.map.layers[layer] ?? []) {
          const key = `L${layer + 1}:${node.type}`;
          typeHistogram.set(key, (typeHistogram.get(key) ?? 0) + 1);
        }
      }
      const edgesByFrom = new Map<string, string[]>();
      for (const [from, to] of result.map.edges) {
        const list = edgesByFrom.get(from) ?? [];
        list.push(to);
        edgesByFrom.set(from, list);
      }
      let pathCount = 0;
      const walk = (id: string): void => {
        if (id.startsWith("n4-")) {
          pathCount += 1;
          return;
        }
        for (const child of edgesByFrom.get(id) ?? []) walk(child);
      };
      for (const start of result.map.startNodeIds) walk(start);
      pathCountHistogram.set(pathCount, (pathCountHistogram.get(pathCount) ?? 0) + 1);
      totalPaths += pathCount;
    }

    // All 8 width triples appear in the batch and the histogram sums to 200.
    expect(widthHistogram.size).toBe(8);
    expect([...widthHistogram.values()].reduce((a, b) => a + b, 0)).toBe(200);
    expect(totalPaths).toBeGreaterThan(200);
    expect(pathCountHistogram.size).toBeGreaterThan(0);
    expect(typeHistogram.size).toBeGreaterThan(0);
    // Batch histogram summary (printed once for CI logs).
    console.info(
      "map batch widths",
      JSON.stringify(Object.fromEntries([...widthHistogram.entries()].sort())),
      "paths",
      JSON.stringify(
        Object.fromEntries([...pathCountHistogram.entries()].sort((a, b) => a[0] - b[0])),
      ),
    );
  });

  it("locks golden hashes for named regression seeds", () => {
    const hashes = NAMED_SEEDS.map((entry) => ({
      name: entry.name,
      seed: entry.seed,
      hash: hashValue(generateMapDetailed(entry.seed).map),
    }));
    expect(hashes).toEqual([
      { name: "typical", seed: "K7M2QX", hash: "e35694fb" },
      { name: "fourPlayerBoss", seed: "R9W4TC", hash: "508d56a3" },
      { name: "fourPlayerEdge", seed: "M3PX8Z", hash: "eb59dd6e" },
      { name: "soloEdge", seed: "H5N8VB", hash: "2e4e8a15" },
      { name: "e2eFast", seed: "E2E2FA", hash: "ea1490e9" },
    ]);
  });
});
