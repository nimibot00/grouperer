import { GLYPH_IDS } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  Archetype,
  EncounterSpec,
  LayoutRoomKind,
  LayoutSpec,
  MapNode,
  MapSpec,
  PuzzleSpec,
  RoomType,
  StaticCircle,
} from "../../src/index.js";
import {
  buildMapEdges,
  buildPack,
  createRng,
  defendShareBudgets,
  emptyEnemyCounts,
  enumeratePathCoords,
  generateEncounterSpec,
  generateMap,
  generateMapDetailed,
  getRoomFallback,
  typeGridSatisfiesConstraints,
  validateEncounterSpec,
  validateMap,
  validateRoomLayout,
} from "../../src/index.js";

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T;

function clone<T>(value: T): DeepMutable<T> {
  return structuredClone(value) as DeepMutable<T>;
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`missing item at ${String(index)}`);
  return item;
}

function nodeAt(m: DeepMutable<MapSpec>, layer: number, col: number): DeepMutable<MapNode> {
  const node = m.layers[layer]?.[col];
  if (node === undefined) throw new Error("missing map node");
  return node;
}

describe("map validation coverage", () => {
  const valid = generateMap("K7M2QX");

  function errorsAfter(mutate: (map: DeepMutable<MapSpec>) => void): string[] {
    const map = clone(valid);
    mutate(map);
    return validateMap(map as unknown as MapSpec);
  }

  it("covers invalid seed, widths, node identity and layer contents", () => {
    expect(errorsAfter((m) => (m.seed = ""))).toContain("seed must be a non-empty string");
    expect(errorsAfter((m) => (m.seed = "x".repeat(65)))).toContain(
      "seed must be a non-empty string",
    );
    expect(errorsAfter((m) => (m.seed = 123 as unknown as string))).toContain(
      "seed must be a non-empty string",
    );
    expect(errorsAfter((m) => m.layers.pop())).toContain("expected 6 layers");
    expect(errorsAfter((m) => m.layers[0]?.push(nodeAt(m, 0, 0)))).toEqual(
      expect.arrayContaining([expect.stringContaining("width must be 2 or 3")]),
    );
    expect(errorsAfter((m) => m.layers[3]?.pop())).toEqual(
      expect.arrayContaining([expect.stringContaining("layer 4 width must be 2")]),
    );
    expect(errorsAfter((m) => m.layers[4]?.pop())).toEqual(
      expect.arrayContaining([expect.stringContaining("layer 5 width must be 2")]),
    );
    expect(errorsAfter((m) => m.layers[5]?.push(nodeAt(m, 5, 0)))).toEqual(
      expect.arrayContaining([expect.stringContaining("layer 6 width must be 1")]),
    );

    const nodes: [string, (node: DeepMutable<MapNode>) => void, string][] = [
      ["id", (n) => (n.id = "bad"), "unexpected id"],
      ["layer", (n) => (n.layer = 9), "wrong layer"],
      ["col", (n) => (n.col = 9), "wrong col"],
      ["x", (n) => (n.x = 0.99), "wrong x"],
      ["type", (n) => (n.type = "elite"), "layer 1-4 type must be attack/defend/puzzle"],
      ["eliteKind", (n) => (n.eliteKind = "bully"), "eliteKind only allowed on layer 5"],
      ["name-empty", (n) => (n.name = ""), "name length must be 1-28"],
      ["name-long", (n) => (n.name = "x".repeat(29)), "name length must be 1-28"],
      ["name-chars", (n) => (n.name = "bad!"), "plain ASCII"],
    ];
    for (const [, mutate, expected] of nodes) {
      expect(errorsAfter((m) => mutate(nodeAt(m, 0, 0)))).toEqual(
        expect.arrayContaining([expect.stringContaining(expected)]),
      );
    }
    expect(
      errorsAfter((m) => {
        nodeAt(m, 0, 0).name = m.layers[0]?.[1]?.name ?? "dup";
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("duplicate name")]));

    expect(errorsAfter((m) => (nodeAt(m, 4, 0).type = "attack"))).toEqual(
      expect.arrayContaining([expect.stringContaining("layer 5 must be elite")]),
    );
    expect(
      errorsAfter((m) => {
        (nodeAt(m, 4, 0) as unknown as { eliteKind: string }).eliteKind = "nope";
      }),
    ).toEqual(
      expect.arrayContaining([expect.stringContaining("must have eliteKind bully or roller")]),
    );
    expect(
      errorsAfter((m) => {
        const node = nodeAt(m, 4, 0);
        const isBully = node.eliteKind === "bully";
        node.name = isBully ? "Wrong Bully" : "Wrong Roller";
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /bully name must be The Big Bully|roller name must be The Big Roller/,
        ),
      ]),
    );
    expect(errorsAfter((m) => (nodeAt(m, 5, 0).type = "attack"))).toEqual(
      expect.arrayContaining([expect.stringContaining("layer 6 must be boss")]),
    );
    expect(errorsAfter((m) => (nodeAt(m, 5, 0).eliteKind = "bully"))).toEqual(
      expect.arrayContaining([expect.stringContaining("boss must not have eliteKind")]),
    );
    expect(errorsAfter((m) => (nodeAt(m, 5, 0).name = "Someone Else"))).toEqual(
      expect.arrayContaining([expect.stringContaining("boss name must be The Long Night")]),
    );
    expect(
      errorsAfter((m) => {
        const source = nodeAt(m, 4, 0);
        if (source.eliteKind !== undefined) nodeAt(m, 4, 1).eliteKind = source.eliteKind;
        nodeAt(m, 4, 1).name = source.name;
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("layer 5 must contain exactly one bully and one roller"),
      ]),
    );

    expect(errorsAfter((m) => m.nodes.pop())).toContain(
      "nodes array must contain every layer node exactly once",
    );
    expect(
      errorsAfter((m) => {
        const first = at(m.nodes, 0);
        const second = at(m.nodes, 1);
        m.nodes[0] = second;
        m.nodes[1] = first;
      }),
    ).toContain("nodes array must be flattened layers in order");
    expect(errorsAfter((m) => m.startNodeIds.pop())).toContain(
      "startNodeIds must equal layer 1 node ids",
    );
    expect(errorsAfter((m) => m.eliteNodeIds.pop())).toContain(
      "eliteNodeIds must equal layer 5 node ids",
    );
    expect(errorsAfter((m) => (m.bossNodeId = "n5-0"))).toContain(
      "bossNodeId must equal the layer 6 node id",
    );
  });

  it("covers edge tampering, ordering, degrees, crossings and reachability", () => {
    expect(
      errorsAfter((m) => {
        const edge = [...(m.edges[0] ?? [])] as [string, string];
        m.edges.push(edge);
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("duplicate edge")]));
    expect(
      errorsAfter((m) => {
        m.edges[0] = ["n1-0", "n9-9"];
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("unknown node")]));
    expect(
      errorsAfter((m) => {
        m.edges[0] = ["n1-0", "n3-0"];
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("adjacent layers")]));
    expect(
      errorsAfter((m) => {
        m.edges = m.edges.slice().reverse();
      }),
    ).toContain("edges must be sorted");
    expect(errorsAfter((m) => m.edges.pop())).toEqual(
      expect.arrayContaining([expect.stringContaining("expected")]),
    );
    expect(
      errorsAfter((m) => {
        m.edges[0] = ["n1-1", "n2-0"];
      }),
    ).toContain("edges do not match the interval rule");
    expect(
      errorsAfter((m) => {
        m.edges = m.edges.filter((edge) => edge[1] !== "n2-0");
      }),
    ).toEqual(
      expect.arrayContaining([expect.stringContaining("must have at least one incoming edge")]),
    );
    expect(
      errorsAfter((m) => {
        m.edges.push(["n6-0", "n6-0"]);
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining("boss node n6-0 must have no outgoing edges"),
      ]),
    );
    expect(
      errorsAfter((m) => {
        m.edges.push(["n2-0", "n1-0"]);
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("must have no incoming edges")]));
    expect(
      errorsAfter((m) => {
        m.edges = m.edges.filter((edge) => edge[0] !== "n1-0");
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("must have 1-2 outgoing edges")]));
    expect(
      errorsAfter((m) => {
        m.edges.push([...(m.edges[0] ?? ["n1-0", "n2-0"])] as [string, string]);
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("must have 1-2 outgoing edges")]));
    expect(
      errorsAfter((m) => {
        const idx = m.edges.findIndex((edge) => edge[0] === "n1-1" && edge[1] === "n2-1");
        if (idx >= 0) m.edges[idx] = ["n1-1", "n2-0"];
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("crossing edges")]));
    expect(
      errorsAfter((m) => {
        m.edges = m.edges.filter((edge) => !(edge[0] ?? "").startsWith("n1-"));
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("is not reachable from layer 1")]));
    expect(
      errorsAfter((m) => {
        m.edges = m.edges.filter((edge) => edge[1] !== "n6-0");
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("cannot reach the boss")]));
    expect(
      errorsAfter((m) => {
        for (const node of m.layers[0] ?? []) node.type = "defend";
      }),
    ).toEqual(expect.arrayContaining([expect.stringContaining("path constraints")]));
  });

  it("covers helper edge cases for widths, path enumeration and type grids", () => {
    expect(buildMapEdges([2])).toEqual([]);
    expect(enumeratePathCoords([])).toEqual([]);
    expect(enumeratePathCoords([2])).toEqual([]);
    expect(typeGridSatisfiesConstraints([2, 2, 2, 2, 2, 1], [])).toBe(false);
    expect(
      typeGridSatisfiesConstraints(
        [2, 2, 2, 2, 2, 1],
        [["attack", "defend"], ["attack"], ["attack", "defend"], ["attack", "defend"]],
      ),
    ).toBe(false);
    expect(
      typeGridSatisfiesConstraints(
        [2, 2, 2, 2, 2, 1],
        [
          ["attack", "defend"],
          ["attack", "defend"],
          ["attack", "defend"],
          ["attack", "elite" as RoomType],
        ],
      ),
    ).toBe(false);
    expect(
      typeGridSatisfiesConstraints(
        [2, 2, 2, 2, 2, 1],
        [
          ["attack", "defend"],
          ["attack", "defend"],
          ["attack", "defend"],
          ["defend", "puzzle"],
        ],
      ),
    ).toBe(false);
    const logs: unknown[] = [];
    const fallback = generateMapDetailed("K7M2QX", {
      typeStepBudget: 1,
      onLog: (entry) => logs.push(entry),
    });
    expect(fallback.fallbackUsed).toBe(true);
    expect(logs).toHaveLength(1);
    expect(fallback.logs).toHaveLength(1);
  });
});

function expectError(errors: readonly string[], text: string): void {
  expect(
    errors.some((entry) => entry.includes(text)),
    `expected error containing "${text}" in:\n${errors.join("\n")}`,
  ).toBe(true);
}

describe("room layout validation coverage", () => {
  function layoutErrors(
    kind: LayoutRoomKind,
    depth: number,
    playerCount: number,
    mutate?: (layout: DeepMutable<LayoutSpec>, puzzle: DeepMutable<PuzzleSpec> | undefined) => void,
  ): string[] {
    const base = getRoomFallback(kind, depth, playerCount);
    const layout = structuredClone(base.layout) as unknown as DeepMutable<LayoutSpec>;
    const puzzle =
      base.puzzle === undefined
        ? undefined
        : (structuredClone(base.puzzle) as unknown as DeepMutable<PuzzleSpec>);
    mutate?.(layout, puzzle);
    return validateRoomLayout(
      layout as unknown as LayoutSpec,
      puzzle as unknown as PuzzleSpec | undefined,
      { kind, depth, playerCount },
    );
  }

  const circle = (x: number, z: number, r: number, kind: StaticCircle["kind"] = "pillar") => ({
    x,
    z,
    r,
    kind,
  });

  it("covers context, archetype, spawn, circle and prop errors", () => {
    const base = getRoomFallback("attack", 2, 2).layout;
    expectError(
      validateRoomLayout(base, undefined, { kind: "attack", depth: 99, playerCount: 2 }),
      "unknown depth 99",
    );
    const elite = getRoomFallback("elite", 5, 2).layout;
    expectError(
      validateRoomLayout(elite, undefined, { kind: "attack", depth: 5, playerCount: 2 }),
      "invalid room kind attack for depth 5",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "weird" as Archetype;
      }),
      "unknown archetype weird",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.playerSpawns.length = 3;
      }),
      "expected 4 player spawns",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(Number.NaN, 0, 1)];
      }),
      "non-finite values",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(0, 3, 0)];
      }),
      "non-positive radius",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [{ x: 0, z: 3, r: 1, kind: "statue" as StaticCircle["kind"] }];
      }),
      "unknown static circle kind",
    );

    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        l.staticCircles = l.staticCircles.filter((c) => c.kind !== "hearth");
        delete (l as Partial<DeepMutable<LayoutSpec>>).hearth;
      }),
      "defend room requires exactly one hearth",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 3, 0.9, "brazier"));
      }),
      "defend room has unexpected puzzle prop",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        const hearth = l.staticCircles.find((c) => c.kind === "hearth");
        if (hearth) hearth.r = 1;
      }),
      "hearth radius must be 1.1",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        l.hearth = { x: 1, z: 1 };
      }),
      "layout.hearth must match",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        const hearth = l.staticCircles.find((c) => c.kind === "hearth");
        if (hearth) {
          hearth.x = 3.6;
          hearth.z = 0;
        }
        l.hearth = { x: 3.6, z: 0 };
      }),
      "hearth must be within 3.5 u of center",
    );

    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 4, 0.9, "brazier"));
      }),
      "rune room has unexpected brazier",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l) => {
        l.staticCircles = l.staticCircles.filter((c) => c.kind !== "obelisk");
      }),
      "rune room requires exactly one obelisk",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l) => {
        const obelisk = l.staticCircles.find((c) => c.kind === "obelisk");
        if (obelisk) obelisk.r = 0.8;
      }),
      "obelisk radius must be 0.9",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l, p) => {
        const obelisk = l.staticCircles.find((c) => c.kind === "obelisk");
        if (obelisk) {
          obelisk.x = 3;
          obelisk.z = 0;
        }
        if (p?.kind === "rune") p.obelisk = { x: 3, z: 0 };
      }),
      "obelisk must be within 2.5 u of center",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 3, 0.9, "obelisk"));
      }),
      "obelisk is only allowed in rune rooms",
    );

    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l) => {
        l.staticCircles = l.staticCircles.filter((c) => c.kind !== "brazier");
      }),
      "ember room requires exactly one brazier",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 4, 0.9, "obelisk"));
      }),
      "ember room has unexpected obelisk",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l) => {
        const brazier = l.staticCircles.find((c) => c.kind === "brazier");
        if (brazier) brazier.r = 0.8;
      }),
      "brazier radius must be 0.9",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        const brazier = l.staticCircles.find((c) => c.kind === "brazier");
        if (brazier) {
          brazier.x = 3;
          brazier.z = 0;
        }
        if (p?.kind === "ember") p.brazier = { x: 3, z: 0 };
      }),
      "brazier must be within 2.5 u of center",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 3, 0.9, "brazier"));
      }),
      "brazier is only allowed in ember rooms",
    );

    expectError(
      layoutErrors("elite", 5, 2, (l) => {
        delete (l as Partial<DeepMutable<LayoutSpec>>).bossSpawn;
      }),
      "requires bossSpawn",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.portals[0] = { x: Number.NaN, z: 0 };
      }),
      "portal has non-finite position",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.portals[0] = { x: l.halfW, z: 0 };
      }),
      "violates bounds clearance",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.portals[0] = { ...at(l.playerSpawns, 0) };
      }),
      "within 3.5 u of a player spawn",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.portals[0] = { x: 0, z: 0 };
        l.staticCircles = [circle(0, 0, 1.5)];
      }),
      "within 2.5 u of a solid prop/pillar",
    );
  });

  it("covers archetype pillar constraints and general clearances", () => {
    const spread: [number, number][] = [
      [-6, -3],
      [-2, -3],
      [2, -3],
      [6, -3],
      [-4, 2],
      [4, 2],
      [-6, 2],
      [6, 2],
      [0, 0],
    ];
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = spread.slice(0, 4).map(([x, z]) => circle(x, z, 0.8));
      }),
      "open room allows 0-3 pillars",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(0, -3, 0.5)];
      }),
      "open pillar radius",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "grove";
      }),
      "grove room requires 5-8 pillars",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "grove";
        l.staticCircles = spread.slice(0, 5).map(([x, z], i) => circle(x, z, i === 0 ? 0.5 : 0.8));
      }),
      "grove pillar radius",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "twin_lanes";
      }),
      "twin_lanes room requires 6-8 pillars",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "twin_lanes";
        l.staticCircles = [1, 2, 3, 4, 5, 6].map((i) => circle(4, -5 + i, 0.8));
      }),
      "twin_lanes left cluster",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "twin_lanes";
        l.staticCircles = [
          circle(-5, -2, 0.8),
          circle(-5, 0, 0.8),
          circle(-5, 2, 0.8),
          circle(5, -2, 0.5),
          circle(5, 0, 0.8),
          circle(5, 2, 0.8),
        ];
      }),
      "twin_lanes pillar radius",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "twin_lanes";
        l.staticCircles = [
          circle(-5, -2, 0.8),
          circle(-5, 0, 0.8),
          circle(-5, 2, 0.8),
          circle(12, -2, 0.8),
          circle(5, 0, 0.8),
          circle(5, 2, 0.8),
        ];
      }),
      "not near ±0.42*halfW",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "twin_lanes";
        l.staticCircles = [
          circle(-0.5, -2, 0.8),
          circle(-0.5, 0, 0.8),
          circle(-0.5, 2, 0.8),
          circle(0.5, -2, 0.8),
          circle(0.5, 0, 0.8),
          circle(0.5, 2, 0.8),
        ];
      }),
      "central lane must be >= 3.2 u",
    );

    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "ring";
        l.staticCircles = spread.slice(0, 4).map(([x, z]) => circle(x, z, 0.8));
      }),
      "ring room requires 5-7 pillars",
    );
    const ringAt = (count: number, angleGapDeg: number, radiusValue = 0.8, dist = 4.5) =>
      Array.from({ length: count }, (_, i) => {
        const angle = ((i * angleGapDeg) / 180) * Math.PI;
        return circle(Math.cos(angle) * dist, Math.sin(angle) * dist, radiusValue);
      });
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "ring";
        l.staticCircles = ringAt(5, 72, 0.5);
      }),
      "ring pillar radius",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "ring";
        l.staticCircles = ringAt(5, 72, 0.8, 2);
      }),
      "outside 4.0-5.2",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.archetype = "ring";
        l.staticCircles = ringAt(7, 51.4286, 0.8, 4.5);
      }),
      "angular gap >= 55",
    );

    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(11.9, 0, 0.8)];
      }),
      "violates wall clearance",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(0, 8.4, 0.8)];
      }),
      "violates wall clearance",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        l.staticCircles.push(circle(2, 0, 0.8));
      }),
      "within 2.4 u of a solid prop",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(at(l.playerSpawns, 0).x + 0.5, at(l.playerSpawns, 0).z, 0.8)];
      }),
      "within 1.6 u of a spawn",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        const portal = at(l.portals, 0);
        l.staticCircles = [circle(portal.x, portal.z, 0.8)];
      }),
      "within 2.5 u of a portal",
    );
    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        l.staticCircles = [circle(0, -3, 0.8), circle(1, -3, 0.8)];
      }),
      "closer than 2.4 u edge gap",
    );
  });

  it("covers rune and ember puzzle rule errors", () => {
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l) => {
        l.staticCircles = l.staticCircles.filter((c) => c.kind !== "obelisk");
      }),
      "rune room requires exactly one obelisk",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") p.obelisk = { x: 1, z: 0 };
      }),
      "rune puzzle obelisk must match",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") p.pads.length = 3;
      }),
      "expected 4 rune pads",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") p.sequence.length = 2;
      }),
      "expected sequence length 3",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") at(p.pads, 1).glyph = at(p.pads, 0).glyph;
      }),
      "duplicate rune pad glyph",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") p.pads.reverse();
      }),
      "deterministic glyph order",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l, p) => {
        if (p?.kind === "rune") {
          at(p.pads, 0).x = l.halfW;
          at(p.pads, 0).z = 0;
        }
      }),
      "violates bounds margin",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l, p) => {
        if (p?.kind === "rune") {
          at(p.pads, 0).x = at(l.playerSpawns, 0).x;
          at(p.pads, 0).z = at(l.playerSpawns, 0).z;
        }
      }),
      "within 2.5 u of a spawn",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l, p) => {
        if (p?.kind === "rune") {
          at(p.pads, 0).x = at(l.portals, 0).x;
          at(p.pads, 0).z = at(l.portals, 0).z;
        }
      }),
      "within 2.0 u of a portal",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") {
          at(p.pads, 0).x = 0;
          at(p.pads, 0).z = 0;
        }
      }),
      "within 1.5 u of a static circle edge",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") at(p.pads, 1).x = at(p.pads, 0).x;
        if (p?.kind === "rune") at(p.pads, 1).z = at(p.pads, 0).z;
      }),
      "closer than 4.0 u",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind !== "rune") return;
        const missing = GLYPH_IDS.find((glyph) => !p.pads.some((pad) => pad.glyph === glyph));
        if (missing) p.sequence[0] = missing;
      }),
      "is not placed on a pad",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune")
          p.sequence = [at(p.pads, 0).glyph, at(p.pads, 0).glyph, at(p.pads, 0).glyph];
      }),
      "duplicate sequence glyph",
    );
    const runePuzzle = getRoomFallback("puzzle_rune", 2, 2).puzzle;
    expectError(
      validateRoomLayout(getRoomFallback("attack", 2, 2).layout, runePuzzle, {
        kind: "attack",
        depth: 2,
        playerCount: 2,
      }),
      "must not include a puzzle spec",
    );

    const emberFallback = getRoomFallback("puzzle_ember", 2, 2);
    expectError(
      validateRoomLayout(emberFallback.layout, undefined, {
        kind: "puzzle_ember",
        depth: 2,
        playerCount: 2,
      }),
      "ember room requires an ember PuzzleSpec",
    );
    const ember = emberFallback.puzzle;
    if (ember?.kind !== "ember") throw new Error("expected ember puzzle");
    expectError(
      validateRoomLayout(emberFallback.layout, runePuzzle, {
        kind: "puzzle_ember",
        depth: 2,
        playerCount: 2,
      }),
      "puzzle must have kind ember",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") p.brazier = { x: 1, z: 0 };
      }),
      "ember puzzle brazier must match",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") p.sockets.length = 1;
      }),
      "expected 2 ember sockets",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") p.embers.length = 1;
      }),
      "expected 2 embers",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") at(p.sockets, 1).glyph = at(p.sockets, 0).glyph;
      }),
      "duplicate socket glyph",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") at(p.sockets, 1).id = at(p.sockets, 0).id;
      }),
      "duplicate socket id",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") p.sockets.reverse();
      }),
      "deterministic glyph order",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind === "ember") {
          at(p.sockets, 0).x = l.halfW;
          at(p.sockets, 0).z = 0;
        }
      }),
      "violates bounds margin",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind !== "ember") return;
        at(p.sockets, 0).x = p.brazier.x;
        at(p.sockets, 0).z = p.brazier.z;
      }),
      "within 6.0 u of the brazier",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind === "ember") {
          at(p.sockets, 0).x = at(l.playerSpawns, 0).x;
          at(p.sockets, 0).z = at(l.playerSpawns, 0).z;
        }
      }),
      "within 2.0 u of a spawn",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind === "ember") {
          at(p.sockets, 0).x = at(l.portals, 0).x;
          at(p.sockets, 0).z = at(l.portals, 0).z;
        }
      }),
      "within 2.0 u of a portal",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind !== "ember") return;
        const brazier = l.staticCircles.find((c) => c.kind === "brazier");
        if (brazier) {
          at(p.sockets, 0).x = brazier.x;
          at(p.sockets, 0).z = brazier.z;
        }
      }),
      "within 2.0 u of a static circle edge",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") {
          at(p.sockets, 1).x = at(p.sockets, 0).x;
          at(p.sockets, 1).z = at(p.sockets, 0).z;
        }
      }),
      "closer than 3.5 u",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") at(p.embers, 1).id = at(p.embers, 0).id;
      }),
      "duplicate ember id",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") at(p.embers, 0).socketId = 999;
      }),
      "references unknown socket",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind === "ember") at(p.embers, 1).socketId = at(p.embers, 0).socketId;
      }),
      "has multiple embers",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (_l, p) => {
        if (p?.kind !== "ember") return;
        const other = GLYPH_IDS.find((glyph) => glyph !== at(p.embers, 0).glyph) ?? "star";
        at(p.embers, 0).glyph = other;
      }),
      "glyph does not match its socket",
    );
  });

  it("covers BFS reachability failures for spawns, portals, puzzle objects and props", () => {
    const huge = layoutErrors("defend", 2, 2, (l) => {
      l.staticCircles = [circle(0, 0, 100)];
    });
    expectError(huge, "a player spawn has no nearby walkable cell");
    expectError(huge, "no walkable cell near the north area for a Bulwark-sized actor");

    expectError(
      layoutErrors("attack", 2, 2, (l) => {
        const portal = at(l.portals, 0);
        l.staticCircles = [circle(portal.x, portal.z, 3)];
      }),
      "has no walkable cell within interaction range",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (_l, p) => {
        if (p?.kind === "rune") {
          const pad = at(p.pads, 0);
          _l.staticCircles = [circle(pad.x, pad.z, 3)];
        }
      }),
      "is not reachable",
    );
    expectError(
      layoutErrors("puzzle_rune", 2, 2, (l, p) => {
        if (p?.kind === "rune") l.staticCircles = [circle(p.obelisk.x, p.obelisk.z, 3)];
      }),
      "obelisk is not reachable",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind === "ember") {
          const socket = at(p.sockets, 0);
          l.staticCircles = [circle(socket.x, socket.z, 3)];
        }
      }),
      "is not reachable",
    );
    expectError(
      layoutErrors("puzzle_ember", 2, 2, (l, p) => {
        if (p?.kind === "ember") l.staticCircles = [circle(p.brazier.x, p.brazier.z, 3)];
      }),
      "ember spawn/brazier is not reachable",
    );
    expectError(
      layoutErrors("defend", 2, 2, (l) => {
        l.staticCircles.push(circle(0, 0, 6));
      }),
      "is not reachable",
    );
  });
});

describe("encounter validation coverage", () => {
  function encounter<T extends EncounterSpec>(kind: T["kind"], depth: number): T {
    return generateEncounterSpec({
      runSeed: "K7M2QX",
      nodeId: "n2-0",
      kind: kind === "puzzle_harass" ? "puzzle_harass" : kind,
      depth,
      playerCount: 2,
      portalCount: 6,
      ...(kind === "elite" ? { eliteKind: "bully" as const } : {}),
      ...(kind === "boss" ? { bossKind: "long_night" as const } : {}),
    }) as T;
  }

  it("rejects invalid inputs, depths, kinds and pack arguments", () => {
    const base = {
      runSeed: "K7M2QX",
      nodeId: "n1-0",
      kind: "attack" as const,
      depth: 1,
      playerCount: 1,
      portalCount: 6,
    };
    expect(() => generateEncounterSpec({ ...base, runSeed: "" })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, runSeed: "x".repeat(65) })).toThrow(RangeError);
    expect(() => generateEncounterSpec({ ...base, runSeed: 1 as unknown as string })).toThrow(
      RangeError,
    );
    expect(() => generateEncounterSpec({ ...base, nodeId: 1 as unknown as string })).toThrow(
      "nodeId",
    );
    expect(() => generateEncounterSpec({ ...base, playerCount: 0 })).toThrow("playerCount");
    expect(() => generateEncounterSpec({ ...base, playerCount: 5 })).toThrow("playerCount");
    expect(() => generateEncounterSpec({ ...base, playerCount: Number.NaN })).toThrow(
      "playerCount",
    );
    expect(() => generateEncounterSpec({ ...base, depth: 1.5 })).toThrow("depth");
    expect(() => generateEncounterSpec({ ...base, depth: Number.NaN })).toThrow("depth");
    expect(() => generateEncounterSpec({ ...base, portalCount: 0 })).toThrow("portalCount");
    expect(() => generateEncounterSpec({ ...base, portalCount: 1.5 })).toThrow("portalCount");
    expect(() =>
      generateEncounterSpec({ ...base, kind: "elite", depth: 4, eliteKind: "bully" }),
    ).toThrow("elite encounters require depth 5");
    expect(() =>
      generateEncounterSpec({
        ...base,
        kind: "elite",
        depth: 5,
        eliteKind: "nope" as unknown as "bully",
      }),
    ).toThrow("eliteKind");
    expect(() =>
      generateEncounterSpec({
        ...base,
        kind: "elite",
        depth: 5,
      }),
    ).toThrow("eliteKind");
    expect(() =>
      generateEncounterSpec({ ...base, kind: "boss", depth: 5, bossKind: "long_night" }),
    ).toThrow("boss encounters require depth 6");
    expect(() =>
      generateEncounterSpec({
        ...base,
        kind: "boss",
        depth: 6,
        bossKind: "other" as unknown as "long_night",
      }),
    ).toThrow("unknown boss kind");
    expect(() => generateEncounterSpec({ ...base, kind: "attack", depth: 5 })).toThrow(
      "require depth 1-4",
    );
    expect(() => generateEncounterSpec({ ...base, kind: "defend", depth: 0 })).toThrow(
      "require depth 1-4",
    );

    expect(() => defendShareBudgets(5, 1)).toThrow(RangeError);
    expect(() => buildPack(10, ["spitter"], 2, createRng("cap"))).toThrow(/capped/);
    expect(() => buildPack(1, ["gloomling"], 1, createRng("x"), { bulwarkCap: 0 })).not.toThrow();
    expect(emptyEnemyCounts()).toMatchObject({ gloomling: 0, skitter: 0 });
  });

  it("flags invalid elite/boss/normal validation contexts and batch basics", () => {
    const elite: EncounterSpec = { kind: "elite", eliteKind: "bully" };
    expectError(
      validateEncounterSpec(elite, { depth: 4, playerCount: 1, portalCount: 6 }),
      "elite encounter requires depth 5",
    );
    expectError(
      validateEncounterSpec(elite, {
        depth: 5,
        playerCount: 1,
        portalCount: 6,
        eliteKind: "roller",
      }),
      "eliteKind mismatch",
    );
    expectError(
      validateEncounterSpec(
        { kind: "elite", eliteKind: "nope" as unknown as "bully" },
        {
          depth: 5,
          playerCount: 1,
          portalCount: 6,
        },
      ),
      "invalid elite kind",
    );
    expectError(
      validateEncounterSpec(
        { kind: "boss", bossKind: "long_night" },
        {
          depth: 5,
          playerCount: 1,
          portalCount: 6,
        },
      ),
      "boss encounter requires depth 6",
    );
    expectError(
      validateEncounterSpec(
        { kind: "boss", bossKind: "other" as unknown as "long_night" },
        { depth: 6, playerCount: 1, portalCount: 6 },
      ),
      "bossKind must be long_night",
    );
    expectError(
      validateEncounterSpec(encounter("attack", 2), {
        depth: 5,
        playerCount: 2,
        portalCount: 6,
      }),
      "normal encounters require depth 1-4",
    );
    expectError(
      validateEncounterSpec(
        { kind: "attack", waves: [] },
        {
          depth: 2,
          playerCount: 2,
          portalCount: 6,
        },
      ),
      "expected 2 waves",
    );

    const attack: DeepMutable<Extract<EncounterSpec, { kind: "attack" }>> = clone(
      encounter<Extract<EncounterSpec, { kind: "attack" }>>("attack", 2),
    );
    const ctx = { depth: 2, playerCount: 2, portalCount: 6 };
    const badBasics = clone(attack);
    const batch = at(at(badBasics.waves, 0).batches, 0);
    batch.portal = -1;
    batch.atTick = -2;
    batch.enemies = { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0 };
    const errors = validateEncounterSpec(badBasics as unknown as EncounterSpec, ctx);
    expectError(errors, "portal index -1 out of range");
    expectError(errors, "batch atTick must be a non-negative integer");
    expectError(errors, "batch must contain at least one enemy");

    const negativeCounts = clone(attack);
    at(at(negativeCounts.waves, 0).batches, 0).enemies.gloomling = -1;
    expectError(
      validateEncounterSpec(negativeCounts as unknown as EncounterSpec, ctx),
      "must be a non-negative integer",
    );
    const fractionalCounts = clone(attack);
    at(at(fractionalCounts.waves, 0).batches, 0).enemies.gloomling = 1.5;
    expectError(
      validateEncounterSpec(fractionalCounts as unknown as EncounterSpec, ctx),
      "must be a non-negative integer",
    );
  });

  it("flags every attack, defend and puzzle validation branch", () => {
    const attack = clone(encounter<Extract<EncounterSpec, { kind: "attack" }>>("attack", 2));
    const attackCtx = { depth: 2, playerCount: 2, portalCount: 6 };
    const wave = at(attack.waves, 0);
    const batch = at(wave.batches, 0);

    const cases: [string, (spec: DeepMutable<typeof attack>) => void][] = [
      ["wrong waveIndex", (s) => (at(s.waves, 0).waveIndex = 2)],
      ["has no batches", (s) => (at(s.waves, 0).batches = [])],
      [
        "exceeds 8 enemies",
        (s) => {
          const b = at(at(s.waves, 0).batches, 0);
          b.enemies.gloomling = 9;
        },
      ],
      ["atTick", (s) => (at(at(s.waves, 0).batches, 0).atTick = 999)],
      [
        "portal progression mismatch",
        (s) => {
          const w = at(s.waves, 0);
          const b = w.batches[1];
          if (b) b.portal = (b.portal + 1) % 6;
        },
      ],
      [
        "not allowed at depth",
        (s) => {
          const b = at(at(s.waves, 0).batches, 0);
          b.enemies.bulwark = 1;
        },
      ],
      [
        "threat",
        (s) => {
          at(at(s.waves, 0).batches, 0).enemies.gloomling += 1;
        },
      ],
      [
        "guaranteed Spitter",
        (s) => {
          for (const b of at(s.waves, 0).batches) b.enemies.spitter = 0;
        },
      ],
      [
        "exceeds Spitter cap",
        (s) => {
          const b = at(at(s.waves, 0).batches, 0);
          b.enemies.spitter = 5;
        },
      ],
      [
        "is empty",
        (s) => {
          for (const b of at(s.waves, 0).batches) {
            b.enemies = { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0 };
          }
        },
      ],
    ];
    for (const [text, mutate] of cases) {
      const spec = clone(attack);
      mutate(spec);
      expectError(validateEncounterSpec(spec as unknown as EncounterSpec, attackCtx), text);
    }
    void wave;
    void batch;

    const attack3 = clone(encounter<Extract<EncounterSpec, { kind: "attack" }>>("attack", 3));
    const attack3Ctx = { depth: 3, playerCount: 2, portalCount: 6 };
    const noBulwark = clone(attack3);
    for (const b of at(noBulwark.waves, 0).batches) b.enemies.bulwark = 0;
    expectError(
      validateEncounterSpec(noBulwark as unknown as EncounterSpec, attack3Ctx),
      "guaranteed Bulwark",
    );
    const tooManyBulwarks = clone(attack3);
    at(at(tooManyBulwarks.waves, 0).batches, 0).enemies.bulwark = 3;
    expectError(
      validateEncounterSpec(tooManyBulwarks as unknown as EncounterSpec, attack3Ctx),
      "exceeds Bulwark cap",
    );

    const defend = clone(encounter<Extract<EncounterSpec, { kind: "defend" }>>("defend", 2));
    const defendCtx = { depth: 2, playerCount: 2, portalCount: 6 };
    const defendCases: [string, (spec: DeepMutable<typeof defend>) => void][] = [
      ["durationTicks", (s) => (s.durationTicks = 1)],
      ["expected 3 defend batches", (s) => s.batches.pop()],
      ["invalid focus", (s) => ((s.batches[0] as unknown as { focus: string }).focus = "x")],
      [
        "focuses must alternate",
        (s) => {
          at(s.batches, 0).focus = "hearth";
          at(s.batches, 1).focus = "hearth";
        },
      ],
      ["atTick", (s) => (at(s.batches, 0).atTick = 999)],
      [
        "portals must be distinct",
        (s) => {
          at(s.batches, 1).portal = at(s.batches, 0).portal;
        },
      ],
      [
        "must include a guaranteed Spitter",
        (s) => {
          for (const b of s.batches) b.enemies.spitter = 0;
        },
      ],
      [
        "threat",
        (s) => {
          at(s.batches, 0).enemies.gloomling += 1;
        },
      ],
      [
        "not allowed at depth",
        (s) => {
          at(s.batches, 0).enemies.bulwark = 1;
        },
      ],
    ];
    for (const [text, mutate] of defendCases) {
      const spec = clone(defend);
      mutate(spec);
      expectError(validateEncounterSpec(spec as unknown as EncounterSpec, defendCtx), text);
    }
    const noHearth = clone(defend);
    for (const b of noHearth.batches) {
      b.focus = b.focus === "hearth" ? "players" : "hearth";
      b.focus = "players";
    }
    expectError(
      validateEncounterSpec(noHearth as unknown as EncounterSpec, {
        depth: 4,
        playerCount: 2,
        portalCount: 6,
      }),
      "defend room",
    );
    const defend3 = clone(encounter<Extract<EncounterSpec, { kind: "defend" }>>("defend", 4));
    at(defend3.batches, 0).enemies.bulwark = 4;
    expectError(
      validateEncounterSpec(defend3 as unknown as EncounterSpec, {
        depth: 4,
        playerCount: 2,
        portalCount: 6,
      }),
      "exceeds Bulwark cap",
    );
    const allPlayers = clone(defend);
    at(allPlayers.batches, 0).focus = "players";
    at(allPlayers.batches, 1).focus = "players";
    at(allPlayers.batches, 2).focus = "players";
    expectError(
      validateEncounterSpec(allPlayers as unknown as EncounterSpec, defendCtx),
      "must alternate",
    );

    const puzzle = clone(
      encounter<Extract<EncounterSpec, { kind: "puzzle_harass" }>>("puzzle_harass", 3),
    );
    const puzzleCtx = { depth: 3, playerCount: 2, portalCount: 6 };
    const puzzleCases: [string, (spec: DeepMutable<typeof puzzle>) => void][] = [
      ["maxActive", (s) => (s.maxActive = 1)],
      [
        "exceeds 2 enemies",
        (s) => {
          at(s.batches, 0).enemies.gloomling = 3;
        },
      ],
      ["atTick", (s) => (at(s.batches, 0).atTick = 999)],
      [
        "threat",
        (s) => {
          at(s.batches, 0).enemies.gloomling += 1;
        },
      ],
      [
        "Bulwark cap is 1",
        (s) => {
          at(s.batches, 0).enemies.bulwark = 2;
        },
      ],
      [
        "must include a guaranteed Spitter",
        (s) => {
          for (const b of s.batches) b.enemies.spitter = 0;
        },
      ],
      [
        "exceeds Spitter cap",
        (s) => {
          at(s.batches, 0).enemies.spitter = 7;
        },
      ],
      ["requires at least one batch", (s) => (s.batches = [])],
    ];
    for (const [text, mutate] of puzzleCases) {
      const spec = clone(puzzle);
      mutate(spec);
      expectError(validateEncounterSpec(spec as unknown as EncounterSpec, puzzleCtx), text);
    }
    const sparseWaves = clone(attack);
    sparseWaves.waves = new Array(3) as typeof sparseWaves.waves;
    expect(
      validateEncounterSpec(sparseWaves as unknown as EncounterSpec, attackCtx).length,
    ).toBeGreaterThan(0);
    const sparseDefend = clone(defend);
    sparseDefend.batches = new Array(3) as typeof sparseDefend.batches;
    expect(
      validateEncounterSpec(sparseDefend as unknown as EncounterSpec, defendCtx).length,
    ).toBeGreaterThan(0);
    const extraDefend = clone(defend);
    extraDefend.batches.push(clone(at(defend.batches, 0)));
    expect(
      validateEncounterSpec(extraDefend as unknown as EncounterSpec, defendCtx).length,
    ).toBeGreaterThan(0);
    const sparsePuzzle = clone(puzzle);
    sparsePuzzle.batches = new Array(1) as typeof sparsePuzzle.batches;
    expect(
      validateEncounterSpec(sparsePuzzle as unknown as EncounterSpec, puzzleCtx).length,
    ).toBeGreaterThan(0);

    const shallowBulwark = clone(
      encounter<Extract<EncounterSpec, { kind: "puzzle_harass" }>>("puzzle_harass", 1),
    );
    at(shallowBulwark.batches, 0).enemies.bulwark = 1;
    expectError(
      validateEncounterSpec(shallowBulwark as unknown as EncounterSpec, {
        depth: 1,
        playerCount: 2,
        portalCount: 6,
      }),
      "cannot spawn in shallow puzzle harassment",
    );
    expectError(
      validateEncounterSpec(shallowBulwark as unknown as EncounterSpec, {
        depth: 1,
        playerCount: 2,
        portalCount: 6,
      }),
      "not allowed at depth 1",
    );
  });
});
