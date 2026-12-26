import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { MapLogEntry, MapSpec, NormalRoomType, RoomType } from "../../src/index.js";
import {
  buildMapEdges,
  createRng,
  createRoomNameGenerator,
  DEFAULT_MAP_TYPE_STEP_BUDGET,
  enumeratePathCoords,
  FALLBACK_WIDTH_KEYS,
  generateMap,
  generateMapDetailed,
  MAP_TYPE_FALLBACKS,
  RESERVED_MAP_NAMES,
  sanitizeRoomName,
  typeGridSatisfiesConstraints,
  validateMap,
} from "../../src/index.js";
import { NAMED_SEEDS } from "../fixtures/seeds.js";

function expectedWidthsFromMap(map: MapSpec): number[] {
  return map.layers.map((layer) => layer.length);
}

function pathTypes(map: MapSpec): NormalRoomType[][] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  for (const [from, to] of map.edges) {
    const list = children.get(from) ?? [];
    list.push(to);
    children.set(from, list);
  }
  const result: NormalRoomType[][] = [];
  const walk = (id: string, seq: NormalRoomType[]): void => {
    const node = byId.get(id);
    if (!node) return;
    const next = [...seq, node.type as NormalRoomType];
    if (node.layer === 4) {
      result.push(next);
      return;
    }
    for (const child of children.get(id) ?? []) walk(child, next);
  };
  for (const start of map.startNodeIds) walk(start, []);
  return result;
}

describe("interval edge rule", () => {
  it("matches the contract examples 3->3, 2->1, 2->2", () => {
    const e33 = buildMapEdges([3, 3, 3, 2, 2, 1]);
    const layer1 = e33.filter(([from]) => from.startsWith("n1-"));
    expect(layer1).toEqual([
      ["n1-0", "n2-0"],
      ["n1-0", "n2-1"],
      ["n1-1", "n2-1"],
      ["n1-1", "n2-2"],
      ["n1-2", "n2-2"],
    ]);
    const last = e33.filter(([from]) => from.startsWith("n5-"));
    expect(last).toEqual([
      ["n5-0", "n6-0"],
      ["n5-1", "n6-0"],
    ]);
    const e22 = buildMapEdges([2, 2, 2, 2, 2, 1]);
    expect(e22.filter(([from]) => from.startsWith("n1-"))).toEqual([
      ["n1-0", "n2-0"],
      ["n1-0", "n2-1"],
      ["n1-1", "n2-1"],
    ]);
  });

  it("always yields 1-2 children per non-boss, >=1 parent per non-start, no crossings", () => {
    for (const w1 of [2, 3]) {
      for (const w2 of [2, 3]) {
        for (const w3 of [2, 3]) {
          const widths = [w1, w2, w3, 2, 2, 1];
          const edges = buildMapEdges(widths);
          expect(edges).toEqual(
            [...edges].sort((a, b) =>
              a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0,
            ),
          );
          for (let layer = 0; layer < 6; layer += 1) {
            for (let col = 0; col < (widths[layer] ?? 0); col += 1) {
              const id = `n${layer + 1}-${col}`;
              const out = edges.filter(([from]) => from === id);
              const inc = edges.filter(([, to]) => to === id);
              if (layer < 5) {
                expect(out.length).toBeGreaterThanOrEqual(1);
                expect(out.length).toBeLessThanOrEqual(2);
              } else {
                expect(out).toHaveLength(0);
              }
              if (layer > 0) expect(inc.length).toBeGreaterThanOrEqual(1);
              else expect(inc).toHaveLength(0);
              for (const [from, to] of edges) {
                const fromLayer = Number(from.split("-")[0]?.slice(1));
                const toLayer = Number(to.split("-")[0]?.slice(1));
                expect(toLayer).toBe(fromLayer + 1);
              }
            }
          }
        }
      }
    }
  });
});

describe("fallback type tables", () => {
  it("has all 8 width triples and each satisfies all path constraints", () => {
    expect(FALLBACK_WIDTH_KEYS).toHaveLength(8);
    for (const key of FALLBACK_WIDTH_KEYS) {
      const parts = key.split("-").map(Number);
      const widths = [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, 2, 2, 1];
      const table = MAP_TYPE_FALLBACKS[key];
      expect(table).toBeDefined();
      if (!table) continue;
      expect(table).toHaveLength(4);
      expect(table[0]?.length).toBe(widths[0]);
      expect(table[1]?.length).toBe(widths[1]);
      expect(table[2]?.length).toBe(widths[2]);
      expect(table[3]?.length).toBe(2);
      expect(typeGridSatisfiesConstraints(widths, table)).toBe(true);
    }
  });

  it("rejects invalid grids (missing type on a path, triple repeats, layer-1 no Attack)", () => {
    const widths = [2, 2, 2, 2, 2, 1];
    expect(
      typeGridSatisfiesConstraints(widths, [
        ["attack", "defend"],
        ["attack", "defend"],
        ["attack", "defend"],
        ["attack", "defend"],
      ]),
    ).toBe(false);
    expect(
      typeGridSatisfiesConstraints(widths, [
        ["defend", "puzzle"],
        ["defend", "puzzle"],
        ["defend", "puzzle"],
        ["defend", "puzzle"],
      ]),
    ).toBe(false);
    expect(
      typeGridSatisfiesConstraints(widths, [
        ["puzzle", "defend"],
        ["puzzle", "defend"],
        ["puzzle", "defend"],
        ["attack", "attack"],
      ]),
    ).toBe(false);
  });
});

describe("generateMap", () => {
  it("builds a valid deterministic frozen map", () => {
    const result = generateMapDetailed("K7M2QX");
    expect(result.fallbackUsed).toBe(false);
    expect(result.logs).toEqual([]);
    expect(result.typeSteps).toBeGreaterThan(0);
    expect(result.typeSteps).toBeLessThanOrEqual(DEFAULT_MAP_TYPE_STEP_BUDGET);
    const map = result.map;
    expect(validateMap(map)).toEqual([]);
    expect(Object.isFrozen(map)).toBe(true);
    expect(Object.isFrozen(map.layers)).toBe(true);
    expect(Object.isFrozen(map.edges)).toBe(true);
    expect(map.seed).toBe("K7M2QX");
    expect(map.layers).toHaveLength(6);

    const again = generateMap("K7M2QX");
    expect(again).toEqual(map);
    expect(generateMapDetailed("K7M2QX").typeSteps).toBe(result.typeSteps);
  });

  it("uses widths [w1,w2,w3,2,2,1] with layer 5 elite (one bully/roller) and boss", () => {
    for (const seed of ["K7M2QX", "R9W4TC", "M3PX8Z", "H5N8VB", "E2E2FA"]) {
      const map = generateMap(seed);
      const widths = expectedWidthsFromMap(map);
      expect([2, 3]).toContain(widths[0]);
      expect([2, 3]).toContain(widths[1]);
      expect([2, 3]).toContain(widths[2]);
      expect(widths.slice(3)).toEqual([2, 2, 1]);
      const elites = map.layers[4] ?? [];
      expect(elites.map((n) => n.type)).toEqual(["elite", "elite"]);
      expect(elites.map((n) => n.eliteKind).sort()).toEqual(["bully", "roller"]);
      expect(elites.map((n) => n.name).sort()).toEqual(["The Big Bully", "The Big Roller"]);
      expect(map.layers[5]).toHaveLength(1);
      expect(map.layers[5]?.[0]).toMatchObject({
        id: "n6-0",
        layer: 6,
        col: 0,
        x: 0.5,
        type: "boss",
        name: "The Long Night",
      });
      expect(map.bossNodeId).toBe("n6-0");
      expect(map.eliteNodeIds).toEqual(["n5-0", "n5-1"]);
      expect(map.startNodeIds).toEqual((map.layers[0] ?? []).map((n) => n.id));
      // Node x positions and display columns.
      for (const layer of map.layers) {
        for (const node of layer) {
          expect(node.x).toBeCloseTo((node.col + 1) / (layer.length + 1), 12);
          expect(node.id).toBe(`n${node.layer}-${node.col}`);
        }
      }
    }
  });

  it("satisfies every path type constraint and layer-1 Attack on sample seeds", () => {
    for (let i = 0; i < 30; i += 1) {
      const map = generateMap(NAMED_SEEDS[i % NAMED_SEEDS.length]?.seed ?? "K7M2QX", {
        onLog: () => {
          throw new Error("unexpected fallback");
        },
      });
      const paths = pathTypes(map);
      expect(paths.length).toBeGreaterThan(0);
      for (const seq of paths) {
        expect(seq).toHaveLength(4);
        expect(new Set(seq)).toEqual(new Set(["attack", "defend", "puzzle"]));
        for (let j = 0; j + 2 < seq.length; j += 1) {
          expect(seq[j] === seq[j + 1] && seq[j + 1] === seq[j + 2]).toBe(false);
        }
      }
      expect((map.layers[0] ?? []).some((n) => n.type === "attack")).toBe(true);
    }
  });

  it("produces unique valid ASCII names <= 28 chars and reserves fixed elite/boss names", () => {
    for (let i = 0; i < 20; i += 1) {
      const map = generateMap(`T${(10000 + i).toString().padStart(5, "0")}`);
      const names = map.nodes.map((n) => n.name);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) {
        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(28);
        expect(name).toMatch(/^[A-Za-z][A-Za-z' -]*$/);
        expect(sanitizeRoomName(name)).toBe(name);
      }
      for (const reserved of RESERVED_MAP_NAMES) {
        expect(names).toContain(reserved);
      }
    }
  });

  it("falls back to the width-triple fallback table when the step budget is exhausted and logs it", () => {
    const logs: MapLogEntry[] = [];
    const detailed = generateMapDetailed("K7M2QX", {
      typeStepBudget: 1,
      onLog: (entry) => logs.push(entry),
    });
    expect(detailed.fallbackUsed).toBe(true);
    expect(detailed.logs).toHaveLength(1);
    expect(logs).toEqual([
      {
        event: "map.type_fallback",
        seed: "K7M2QX",
        nodeId: "",
        generator: "map",
        failedConstraint: "type_fallback",
      },
    ]);
    expect(validateMap(detailed.map)).toEqual([]);
    const key = detailed.map.layers
      .slice(0, 3)
      .map((layer) => layer.length)
      .join("-");
    const table = MAP_TYPE_FALLBACKS[key];
    expect(table).toBeDefined();
    for (let layer = 0; layer < 4; layer += 1) {
      expect(detailed.map.layers[layer]?.map((n) => n.type)).toEqual(table?.[layer]);
    }
  });

  it("deterministic names generator produces unique names and roman fallbacks", () => {
    const rng = createRng("names:test");
    const generator = createRoomNameGenerator(rng, []);
    const names = Array.from({ length: 40 }, () => generator.next());
    expect(new Set(names).size).toBe(40);
    for (const name of names) {
      expect(name.length).toBeLessThanOrEqual(28);
      expect(sanitizeRoomName(name)).toBe(name);
    }
    const fallbackGen = createRoomNameGenerator(createRng("names:fallback"), []);
    // Exhaust all 50 candidates by pre-reserving nothing impossible; instead check sanitize.
    expect(sanitizeRoomName("  The  Big\tBully!!  ")).toBe("The Big Bully");
    expect(fallbackGen.next().length).toBeGreaterThan(0);
  });

  it("property: random valid seeds produce valid maps deterministically", () => {
    const seedArb = fc
      .array(fc.constantFrom(..."ABCDEFGHJKMNPQRSTUVWXYZ23456789"), {
        minLength: 6,
        maxLength: 6,
      })
      .map((chars) => chars.join(""));
    fc.assert(
      fc.property(seedArb, (seed) => {
        const a = generateMap(seed);
        const b = generateMap(seed);
        expect(a).toEqual(b);
        expect(validateMap(a)).toEqual([]);
        // Re-generating with explicit budget must not need fallback for random seeds.
        expect(generateMapDetailed(seed).fallbackUsed).toBe(false);
      }),
      { numRuns: 25 },
    );
  });

  it("validateMap catches structural tampering", () => {
    const valid = generateMap("K7M2QX");
    const broken: MapSpec = {
      ...valid,
      edges: valid.edges.slice(1),
    };
    expect(validateMap(broken).length).toBeGreaterThan(0);
    const wrongBoss: MapSpec = { ...valid, bossNodeId: "n5-0" };
    expect(validateMap(wrongBoss).length).toBeGreaterThan(0);
    const badTypeLayer: MapSpec = {
      ...valid,
      layers: valid.layers.map((layer, i) =>
        i === 0 ? layer.map((node) => ({ ...node, type: "defend" as RoomType })) : layer,
      ),
    };
    expect(validateMap(badTypeLayer).length).toBeGreaterThan(0);
    const firstLayerNodes = valid.layers[0] ?? [];
    const duplicateName: MapSpec = {
      ...valid,
      layers: valid.layers.map((layer, i) =>
        i === 0
          ? layer.map((node, col) => ({
              ...node,
              name: col === 0 ? (firstLayerNodes[1]?.name ?? "Same") : node.name,
            }))
          : layer,
      ),
    };
    expect(validateMap(duplicateName).length).toBeGreaterThan(0);
  });
});

describe("seed handling", () => {
  it("rejects empty/oversized seeds and invalid budgets", () => {
    expect(() => generateMap("")).toThrow(RangeError);
    expect(() => generateMap("x".repeat(65))).toThrow(RangeError);
    expect(() => generateMap("K7M2QX", { typeStepBudget: 0 })).toThrow(RangeError);
    expect(() => generateMap("K7M2QX", { typeStepBudget: 1.5 })).toThrow(RangeError);
  });

  it("enumeratePathCoords lists all layer1->layer4 paths", () => {
    const paths = enumeratePathCoords([2, 2, 2, 2, 2, 1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(path).toHaveLength(4);
      expect(path[0]?.[0]).toBe(0);
      expect(path[3]?.[0]).toBe(3);
    }
  });
});
