import type { EliteKind } from "../content/elites.js";
import type { Rng } from "../rng.js";
import { rngForStream } from "../rng.js";
import { MAP_TYPE_FALLBACKS } from "./map-fallbacks.js";
import { createRoomNameGenerator, RESERVED_MAP_NAMES, sanitizeRoomName } from "./names.js";

export const NORMAL_ROOM_TYPES = ["attack", "defend", "puzzle"] as const;
export type NormalRoomType = (typeof NORMAL_ROOM_TYPES)[number];
export type RoomType = NormalRoomType | "elite" | "boss";

export type MapWidths = readonly [number, number, number, number, number, number];

export interface MapNode {
  readonly id: string;
  readonly layer: number;
  readonly col: number;
  readonly x: number;
  readonly type: RoomType;
  readonly name: string;
  readonly eliteKind?: EliteKind;
}

export interface MapSpec {
  readonly seed: string;
  readonly layers: readonly (readonly MapNode[])[];
  readonly nodes: readonly MapNode[];
  readonly edges: readonly (readonly [string, string])[];
  readonly startNodeIds: readonly string[];
  readonly eliteNodeIds: readonly string[];
  readonly bossNodeId: string;
}

export interface MapLogEntry {
  readonly event: "map.type_fallback";
  readonly seed: string;
  readonly nodeId: string;
  readonly generator: "map";
  readonly failedConstraint: "type_fallback";
}

export interface GenerateMapOptions {
  /** Randomized backtracking step budget (default 20,000). */
  readonly typeStepBudget?: number;
  readonly onLog?: (entry: MapLogEntry) => void;
}

export interface MapGenerationResult {
  readonly map: MapSpec;
  readonly fallbackUsed: boolean;
  readonly logs: readonly MapLogEntry[];
  readonly typeSteps: number;
}

export const DEFAULT_MAP_TYPE_STEP_BUDGET = 20_000;
export const MAP_LAYER_COUNT = 6;

export function mapNodeId(layerIndex: number, col: number): string {
  return `n${layerIndex + 1}-${col}`;
}

function widthAt(widths: readonly number[], layer: number): number {
  return widths[layer] ?? 0;
}

/** Exact C5 §2.2 interval edge rule, sorted lexicographically by [from, to]. */
export function buildMapEdges(widths: readonly number[]): readonly (readonly [string, string])[] {
  const edges: [string, string][] = [];
  for (let layer = 0; layer < MAP_LAYER_COUNT - 1; layer += 1) {
    const wC = widths[layer];
    const wN = widths[layer + 1];
    if (wC === undefined || wN === undefined) continue;
    for (let a = 0; a < wC; a += 1) {
      const start = Math.floor((a * wN) / wC);
      const end = Math.min(wN - 1, Math.floor(((a + 1) * wN) / wC));
      for (let c = start; c <= end; c += 1) {
        edges.push([mapNodeId(layer, a), mapNodeId(layer + 1, c)]);
      }
    }
  }
  edges.sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0,
  );
  return Object.freeze(edges.map((edge) => Object.freeze([edge[0], edge[1]] as const)));
}

/** All layer-1 -> layer-4 paths as sequences of [layerIndex, col], in deterministic order. */
export function enumeratePathCoords(
  widths: readonly number[],
): readonly (readonly (readonly [number, number])[])[] {
  const paths: (readonly [number, number])[][] = [];
  const walk = (layer: number, col: number, trail: [number, number][]): void => {
    const nextTrail: [number, number][] = [...trail, [layer, col]];
    if (layer === 3) {
      paths.push(nextTrail);
      return;
    }
    const wC = widths[layer];
    const wN = widths[layer + 1];
    if (wC === undefined || wN === undefined) return;
    const start = Math.floor((col * wN) / wC);
    const end = Math.min(wN - 1, Math.floor(((col + 1) * wN) / wC));
    for (let c = start; c <= end; c += 1) walk(layer + 1, c, nextTrail);
  };
  const firstWidth = widths[0] ?? 0;
  for (let col = 0; col < firstWidth; col += 1) walk(0, col, []);
  return paths;
}

/** Validate a 4-layer normal type grid against all C5 §2.3 path constraints. */
export function typeGridSatisfiesConstraints(
  widths: readonly number[],
  grid: readonly (readonly RoomType[])[],
): boolean {
  if (grid.length < 4) return false;
  for (let layer = 0; layer < 4; layer += 1) {
    if ((grid[layer]?.length ?? 0) !== widths[layer]) return false;
  }
  const layer1 = grid[0] ?? [];
  if (!layer1.includes("attack")) return false;
  for (const path of enumeratePathCoords(widths)) {
    const seq: RoomType[] = [];
    for (const [layer, col] of path) {
      const type = grid[layer]?.[col];
      if (type !== "attack" && type !== "defend" && type !== "puzzle") return false;
      seq.push(type);
    }
    if (new Set(seq).size < 3) return false;
    for (let i = 0; i + 2 < seq.length; i += 1) {
      if (seq[i] === seq[i + 1] && seq[i + 1] === seq[i + 2]) return false;
    }
  }
  return true;
}

function widthsKey(widths: readonly number[]): string {
  return `${widths[0] ?? 0}-${widths[1] ?? 0}-${widths[2] ?? 0}`;
}

function assignTypes(
  runSeed: string,
  widths: MapWidths,
  rng: Rng,
  budget: number,
  onLog: ((entry: MapLogEntry) => void) | undefined,
): {
  grid: NormalRoomType[][];
  fallbackUsed: boolean;
  logs: MapLogEntry[];
  steps: number;
} {
  const variables: { layer: number; col: number; id: string }[] = [];
  for (let layer = 0; layer < 4; layer += 1) {
    const width = widthAt(widths, layer);
    for (let col = 0; col < width; col += 1) {
      variables.push({ layer, col, id: mapNodeId(layer, col) });
    }
  }
  const typeOrders = new Map<string, readonly NormalRoomType[]>();
  for (const variable of variables) {
    typeOrders.set(variable.id, rng.shuffle(NORMAL_ROOM_TYPES));
  }
  const paths = enumeratePathCoords(widths);
  const assigned = new Map<string, NormalRoomType>();
  const layer1Width = widths[0];
  let steps = 0;
  let aborted = false;

  const prefixOk = (layer: number, col: number): boolean => {
    if (layer === 0 && col === layer1Width - 1) {
      let hasAttack = false;
      for (let c = 0; c < layer1Width; c += 1) {
        if (assigned.get(mapNodeId(0, c)) === "attack") {
          hasAttack = true;
          break;
        }
      }
      if (!hasAttack) return false;
    }
    for (const path of paths) {
      const seq: NormalRoomType[] = [];
      for (const [pLayer, pCol] of path) {
        const type = assigned.get(mapNodeId(pLayer, pCol));
        if (type === undefined) break;
        seq.push(type);
      }
      for (let i = 0; i + 2 < seq.length; i += 1) {
        if (seq[i] === seq[i + 1] && seq[i + 1] === seq[i + 2]) return false;
      }
      const unique = new Set(seq);
      const missing = 3 - unique.size;
      const remaining = 4 - seq.length;
      if (missing > remaining) return false;
      if (seq.length === 4 && unique.size < 3) return false;
    }
    return true;
  };

  const dfs = (index: number): boolean => {
    if (aborted) return false;
    if (index === variables.length) return true;
    const variable = variables[index];
    if (variable === undefined) return false;
    const order = typeOrders.get(variable.id);
    if (order === undefined) return false;
    for (const type of order) {
      steps += 1;
      if (steps > budget) {
        aborted = true;
        return false;
      }
      assigned.set(variable.id, type);
      if (prefixOk(variable.layer, variable.col) && dfs(index + 1)) return true;
      assigned.delete(variable.id);
      if (aborted) return false;
    }
    return false;
  };

  if (dfs(0)) {
    const grid: NormalRoomType[][] = [];
    for (let layer = 0; layer < 4; layer += 1) {
      const row: NormalRoomType[] = [];
      for (let col = 0; col < widthAt(widths, layer); col += 1) {
        const type = assigned.get(mapNodeId(layer, col));
        if (type === undefined) throw new Error("map type assignment incomplete");
        row.push(type);
      }
      grid.push(row);
    }
    return { grid, fallbackUsed: false, logs: [], steps };
  }

  const key = widthsKey(widths);
  const table = MAP_TYPE_FALLBACKS[key];
  if (table === undefined || !typeGridSatisfiesConstraints(widths, table)) {
    throw new Error(`missing or invalid map type fallback for widths ${key}`);
  }
  const grid: NormalRoomType[][] = [];
  for (let layer = 0; layer < 4; layer += 1) {
    const row: NormalRoomType[] = [];
    for (let col = 0; col < widthAt(widths, layer); col += 1) {
      const type = table[layer]?.[col];
      if (type !== "attack" && type !== "defend" && type !== "puzzle") {
        throw new Error(`invalid map type fallback ${key}`);
      }
      row.push(type);
    }
    grid.push(row);
  }
  const log: MapLogEntry = {
    event: "map.type_fallback",
    seed: runSeed,
    nodeId: "",
    generator: "map",
    failedConstraint: "type_fallback",
  };
  onLog?.(log);
  return { grid, fallbackUsed: true, logs: [log], steps };
}

/**
 * Generate the six-layer run map from `runSeed` (C5 §2). Deterministic, pure, frozen.
 * Uses the independent `map` stream for widths/elite order/type search and `names` for names.
 */
export function generateMapDetailed(
  runSeed: string,
  options: GenerateMapOptions = {},
): MapGenerationResult {
  if (typeof runSeed !== "string" || runSeed.length === 0 || runSeed.length > 64) {
    throw new RangeError("runSeed must be a non-empty string of at most 64 characters");
  }
  const budget = options.typeStepBudget ?? DEFAULT_MAP_TYPE_STEP_BUDGET;
  if (!Number.isInteger(budget) || budget < 1) {
    throw new RangeError("typeStepBudget must be a positive integer");
  }
  const rng = rngForStream(runSeed, "map");
  const widths: MapWidths = [2 + rng.int(2), 2 + rng.int(2), 2 + rng.int(2), 2, 2, 1];
  const eliteShuffle = rng.shuffle(["bully", "roller"] as const);
  const eliteKinds: readonly [EliteKind, EliteKind] = [
    eliteShuffle[0] ?? "bully",
    eliteShuffle[1] ?? "roller",
  ];
  const typeResult = assignTypes(runSeed, widths, rng, budget, options.onLog);

  const rngNames = rngForStream(runSeed, "names");
  const nameGenerator = createRoomNameGenerator(rngNames, RESERVED_MAP_NAMES);

  const nodeLayers: MapNode[][] = [];
  const nodes: MapNode[] = [];
  for (let layerIndex = 0; layerIndex < MAP_LAYER_COUNT; layerIndex += 1) {
    const width = widthAt(widths, layerIndex);
    const layerNodes: MapNode[] = [];
    for (let col = 0; col < width; col += 1) {
      let type: RoomType;
      let name: string;
      let eliteKind: EliteKind | undefined;
      if (layerIndex < 4) {
        const normalType = typeResult.grid[layerIndex]?.[col];
        if (normalType === undefined) throw new Error("map type grid missing entry");
        type = normalType;
        name = nameGenerator.next();
      } else if (layerIndex === 4) {
        type = "elite";
        eliteKind = col === 0 ? eliteKinds[0] : eliteKinds[1];
        name = eliteKind === "bully" ? "The Big Bully" : "The Big Roller";
      } else {
        type = "boss";
        name = "The Long Night";
      }
      const node: MapNode = Object.freeze({
        id: mapNodeId(layerIndex, col),
        layer: layerIndex + 1,
        col,
        x: (col + 1) / (width + 1),
        type,
        name,
        ...(eliteKind !== undefined ? { eliteKind } : {}),
      });
      layerNodes.push(node);
      nodes.push(node);
    }
    nodeLayers.push(layerNodes);
  }

  const edges = buildMapEdges(widths);
  const frozenLayers = Object.freeze(nodeLayers.map((layer) => Object.freeze(layer)));
  const firstLayer = nodeLayers[0] ?? [];
  const eliteLayer = nodeLayers[4] ?? [];
  const bossLayer = nodeLayers[5] ?? [];
  const bossNode = bossLayer[0];
  if (bossNode === undefined) throw new Error("map missing boss node");

  const map: MapSpec = Object.freeze({
    seed: runSeed,
    layers: frozenLayers,
    nodes: Object.freeze(nodes),
    edges,
    startNodeIds: Object.freeze(firstLayer.map((node) => node.id)),
    eliteNodeIds: Object.freeze(eliteLayer.map((node) => node.id)),
    bossNodeId: bossNode.id,
  });

  return {
    map,
    fallbackUsed: typeResult.fallbackUsed,
    logs: Object.freeze(typeResult.logs),
    typeSteps: typeResult.steps,
  };
}

/** Generate a frozen MapSpec for `runSeed`. */
export function generateMap(runSeed: string, options: GenerateMapOptions = {}): MapSpec {
  return generateMapDetailed(runSeed, options).map;
}

function edgeCompare(a: readonly [string, string], b: readonly [string, string]): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  return 0;
}

/** Validate a MapSpec against all C5 §2 constraints; returns errors (empty when valid). */
export function validateMap(map: MapSpec): string[] {
  const errors: string[] = [];
  const fail = (message: string): void => {
    errors.push(message);
  };
  if (typeof map.seed !== "string" || map.seed.length === 0 || map.seed.length > 64) {
    fail("seed must be a non-empty string");
  }
  if (map.layers.length !== MAP_LAYER_COUNT) {
    fail(`expected ${MAP_LAYER_COUNT} layers`);
    return errors;
  }
  const widths = map.layers.map((layer) => layer.length);
  for (let layer = 0; layer < 3; layer += 1) {
    const w = widths[layer];
    if (w !== 2 && w !== 3) fail(`layer ${layer + 1} width must be 2 or 3, got ${w}`);
  }
  if (widths[3] !== 2) fail(`layer 4 width must be 2, got ${widths[3]}`);
  if (widths[4] !== 2) fail(`layer 5 width must be 2, got ${widths[4]}`);
  if (widths[5] !== 1) fail(`layer 6 width must be 1, got ${widths[5]}`);

  const flattened: MapNode[] = [];
  const nameSet = new Set<string>();
  let bullyCount = 0;
  let rollerCount = 0;

  for (let layerIndex = 0; layerIndex < MAP_LAYER_COUNT; layerIndex += 1) {
    const layerNodes = map.layers[layerIndex];
    if (!layerNodes) {
      fail(`missing layer ${layerIndex + 1}`);
      continue;
    }
    const width = layerNodes.length;
    for (let col = 0; col < width; col += 1) {
      const node = layerNodes[col];
      if (!node) {
        fail(`missing node at layer ${layerIndex + 1} col ${col}`);
        continue;
      }
      flattened.push(node);
      const label = `node ${node.id}`;
      if (node.id !== mapNodeId(layerIndex, col)) {
        fail(`${label}: unexpected id (expected ${mapNodeId(layerIndex, col)})`);
      }
      if (node.layer !== layerIndex + 1) fail(`${label}: wrong layer ${node.layer}`);
      if (node.col !== col) fail(`${label}: wrong col ${node.col}`);
      const expectedX = (col + 1) / (width + 1);
      if (Math.abs(node.x - expectedX) > 1e-12) fail(`${label}: wrong x ${node.x}`);
      if (layerIndex < 4) {
        if (node.type !== "attack" && node.type !== "defend" && node.type !== "puzzle") {
          fail(`${label}: layer 1-4 type must be attack/defend/puzzle`);
        }
        if (node.eliteKind !== undefined) fail(`${label}: eliteKind only allowed on layer 5`);
      } else if (layerIndex === 4) {
        if (node.type !== "elite") fail(`${label}: layer 5 must be elite`);
        if (node.eliteKind !== "bully" && node.eliteKind !== "roller") {
          fail(`${label}: layer 5 must have eliteKind bully or roller`);
        } else if (node.eliteKind === "bully") {
          bullyCount += 1;
          if (node.name !== "The Big Bully") fail(`${label}: bully name must be The Big Bully`);
        } else {
          rollerCount += 1;
          if (node.name !== "The Big Roller") fail(`${label}: roller name must be The Big Roller`);
        }
      } else {
        if (node.type !== "boss") fail(`${label}: layer 6 must be boss`);
        if (node.eliteKind !== undefined) fail(`${label}: boss must not have eliteKind`);
        if (node.name !== "The Long Night") fail(`${label}: boss name must be The Long Night`);
      }
      if (node.name.length === 0 || node.name.length > 28) {
        fail(`${label}: name length must be 1-28`);
      }
      if (sanitizeRoomName(node.name) !== node.name) {
        fail(`${label}: name must be plain ASCII letters/spaces/apostrophes/hyphens`);
      }
      if (nameSet.has(node.name)) fail(`${label}: duplicate name ${node.name}`);
      nameSet.add(node.name);
    }
  }
  if (bullyCount !== 1 || rollerCount !== 1) {
    fail("layer 5 must contain exactly one bully and one roller");
  }
  if (map.nodes.length !== flattened.length) {
    fail("nodes array must contain every layer node exactly once");
  } else {
    for (let i = 0; i < flattened.length; i += 1) {
      if (map.nodes[i] !== flattened[i] && map.nodes[i]?.id !== flattened[i]?.id) {
        fail("nodes array must be flattened layers in order");
        break;
      }
    }
  }
  const nodeIds = new Set(flattened.map((node) => node.id));
  const firstLayer = map.layers[0] ?? [];
  const eliteLayer = map.layers[4] ?? [];
  const bossLayer = map.layers[5] ?? [];
  if (
    map.startNodeIds.length !== firstLayer.length ||
    map.startNodeIds.some((id, i) => id !== firstLayer[i]?.id)
  ) {
    fail("startNodeIds must equal layer 1 node ids");
  }
  if (
    map.eliteNodeIds.length !== eliteLayer.length ||
    map.eliteNodeIds.some((id, i) => id !== eliteLayer[i]?.id)
  ) {
    fail("eliteNodeIds must equal layer 5 node ids");
  }
  if (map.bossNodeId !== bossLayer[0]?.id) {
    fail("bossNodeId must equal the layer 6 node id");
  }

  // Edges: sorted, adjacent layers only, exact interval rule, degrees, crossings, reachability.
  const edgeSeen = new Set<string>();
  let edgeOrderOk = true;
  for (let i = 0; i < map.edges.length; i += 1) {
    const edge = map.edges[i];
    if (!edge) continue;
    const prev = map.edges[i - 1];
    if (prev !== undefined && edgeCompare(prev, edge) > 0) edgeOrderOk = false;
    const key = `${edge[0]}->${edge[1]}`;
    if (edgeSeen.has(key)) fail(`duplicate edge ${key}`);
    edgeSeen.add(key);
    const from = flattened.find((node) => node.id === edge[0]);
    const to = flattened.find((node) => node.id === edge[1]);
    if (!from || !to) {
      fail(`edge references unknown node: ${key}`);
      continue;
    }
    if (to.layer !== from.layer + 1) fail(`edge must connect adjacent layers: ${key}`);
  }
  if (!edgeOrderOk) fail("edges must be sorted");
  const expectedEdges = buildMapEdges(widths);
  if (map.edges.length !== expectedEdges.length) {
    fail(`expected ${expectedEdges.length} edges, got ${map.edges.length}`);
  } else {
    for (let i = 0; i < expectedEdges.length; i += 1) {
      const expected = expectedEdges[i];
      const actual = map.edges[i];
      if (!expected || !actual || expected[0] !== actual[0] || expected[1] !== actual[1]) {
        fail("edges do not match the interval rule");
        break;
      }
    }
  }
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const edge of map.edges) {
    const list = children.get(edge[0]) ?? [];
    list.push(edge[1]);
    children.set(edge[0], list);
    const pList = parents.get(edge[1]) ?? [];
    pList.push(edge[0]);
    parents.set(edge[1], pList);
  }
  for (const node of flattened) {
    if (nodeIds.has(node.id) === false) continue;
    const out = children.get(node.id) ?? [];
    const inc = parents.get(node.id) ?? [];
    if (node.layer === 1) {
      if (inc.length !== 0) fail(`start node ${node.id} must have no incoming edges`);
    } else if (inc.length < 1) {
      fail(`node ${node.id} must have at least one incoming edge`);
    }
    if (node.layer < 6) {
      if (out.length < 1 || out.length > 2) {
        fail(`node ${node.id} must have 1-2 outgoing edges, got ${out.length}`);
      }
    } else if (out.length !== 0) {
      fail(`boss node ${node.id} must have no outgoing edges`);
    }
  }
  for (let layerIndex = 0; layerIndex < MAP_LAYER_COUNT - 1; layerIndex += 1) {
    const layerNodes = map.layers[layerIndex] ?? [];
    for (let a = 0; a < layerNodes.length; a += 1) {
      for (let b = a + 1; b < layerNodes.length; b += 1) {
        const nodeA = layerNodes[a];
        const nodeB = layerNodes[b];
        if (!nodeA || !nodeB) continue;
        const outA = children.get(nodeA.id) ?? [];
        const outB = children.get(nodeB.id) ?? [];
        if (outA.length === 0 || outB.length === 0) continue;
        const maxA = Math.max(...outA.map((id) => parseInt(id.split("-")[1] ?? "0", 10)));
        const minB = Math.min(...outB.map((id) => parseInt(id.split("-")[1] ?? "0", 10)));
        if (maxA > minB) fail(`crossing edges between ${nodeA.id} and ${nodeB.id}`);
      }
    }
  }
  const startIds = firstLayer.flatMap((node) => (node ? [node.id] : []));
  const reachableForward = new Set<string>(startIds);
  const queue = [...startIds];
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) continue;
    for (const child of children.get(current) ?? []) {
      if (!reachableForward.has(child)) {
        reachableForward.add(child);
        queue.push(child);
      }
    }
  }
  for (const node of flattened) {
    if (!reachableForward.has(node.id)) fail(`node ${node.id} is not reachable from layer 1`);
  }
  const bossId = bossLayer[0]?.id;
  if (bossId !== undefined) {
    const canReachBoss = new Set<string>([bossId]);
    const backQueue = [bossId];
    while (backQueue.length > 0) {
      const current = backQueue.shift();
      if (current === undefined) continue;
      for (const parent of parents.get(current) ?? []) {
        if (!canReachBoss.has(parent)) {
          canReachBoss.add(parent);
          backQueue.push(parent);
        }
      }
    }
    for (const node of flattened) {
      if (!canReachBoss.has(node.id)) fail(`node ${node.id} cannot reach the boss`);
    }
  }

  // Path type constraints over layers 1-4.
  if (widths.slice(0, 4).every((w) => typeof w === "number" && w > 0)) {
    const grid: RoomType[][] = [];
    for (let layer = 0; layer < 4; layer += 1) {
      grid.push((map.layers[layer] ?? []).flatMap((node) => (node ? [node.type] : [])));
    }
    if (!typeGridSatisfiesConstraints(widths, grid)) {
      fail("layer 1-4 type assignment violates path constraints");
    }
    if (!(map.layers[0] ?? []).some((node) => node?.type === "attack")) {
      fail("layer 1 must contain at least one attack node");
    }
  }

  return errors;
}

export function assertValidMap(map: MapSpec): void {
  const errors = validateMap(map);
  if (errors.length > 0) {
    throw new Error(`invalid map: ${errors.join("; ")}`);
  }
}
