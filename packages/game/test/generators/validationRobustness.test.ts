import { describe, expect, it } from "vitest";
import type { EncounterSpec, MapSpec } from "../../src/index.js";
import {
  generateEncounterSpec,
  generateMap,
  validateEncounterSpec,
  validateMap,
} from "../../src/index.js";

describe("generator validator robustness (B-025)", () => {
  it("validateMap reports missing layer nodes instead of throwing", () => {
    const map = structuredClone(generateMap("K7M2QX")) as unknown as {
      layers: unknown[][];
    };
    map.layers[0] = map.layers[0] ?? [];
    map.layers[0][0] = undefined;
    let errors: string[] = [];
    expect(() => {
      errors = validateMap(map as unknown as MapSpec);
    }).not.toThrow();
    expect(errors.some((entry) => entry.includes("missing node at layer 1 col 0"))).toBe(true);
  });

  it("validateEncounterSpec flags sparse waves and batches without throwing", () => {
    const sparseWaves = {
      kind: "attack",
      waves: new Array(2),
    } as unknown as EncounterSpec;
    const waveErrors = validateEncounterSpec(sparseWaves, {
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    expect(waveErrors.some((entry) => entry.includes("wave 0 is missing"))).toBe(true);

    const attack = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "attack",
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    const sparseBatches = structuredClone(attack) as unknown as {
      waves: { waveIndex: number; batches: unknown[] }[];
    };
    if (sparseBatches.waves[0] !== undefined) {
      sparseBatches.waves[0].batches = new Array(1);
    }
    let batchErrors: string[] = [];
    expect(() => {
      batchErrors = validateEncounterSpec(sparseBatches as unknown as EncounterSpec, {
        depth: 2,
        playerCount: 2,
        portalCount: 6,
      });
    }).not.toThrow();
    expect(batchErrors.some((entry) => entry.includes("batch 0 is missing"))).toBe(true);

    const defend = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "defend",
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    const sparseDefend = structuredClone(defend) as unknown as { batches: unknown[] };
    sparseDefend.batches[0] = undefined;
    const defendErrors = validateEncounterSpec(sparseDefend as unknown as EncounterSpec, {
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    expect(defendErrors.some((entry) => entry.includes("batch 0 is missing"))).toBe(true);

    const puzzle = generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: "puzzle_harass",
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    const sparsePuzzle = structuredClone(puzzle) as unknown as { batches: unknown[] };
    sparsePuzzle.batches[0] = undefined;
    const puzzleErrors = validateEncounterSpec(sparsePuzzle as unknown as EncounterSpec, {
      depth: 2,
      playerCount: 2,
      portalCount: 6,
    });
    expect(puzzleErrors.some((entry) => entry.includes("batch 0 is missing"))).toBe(true);
  });
});
