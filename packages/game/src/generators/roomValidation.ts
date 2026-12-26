import type { GlyphId } from "@grouperer/protocol";
import { GLYPH_IDS } from "@grouperer/protocol";
import { EMBER_DELIVERY_CONFIG, RUNE_RELAY_CONFIG } from "../content/puzzle.js";
import { roomLayoutClearances } from "./room-clearances.js";
import type {
  Archetype,
  LayoutRoomKind,
  LayoutSpec,
  PuzzleSpec,
  StaticCircle,
  Vec2,
} from "./roomTypes.js";
import { isValidKindDepth, roomDimensions } from "./roomTypes.js";

export interface RoomLayoutValidationContext {
  readonly kind: LayoutRoomKind;
  readonly depth: number;
  readonly playerCount: number;
}

interface BfsGrid {
  readonly nx: number;
  readonly nz: number;
  readonly step: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly centersX: readonly number[];
  readonly centersZ: readonly number[];
  readonly walkable: Uint8Array;
}

const BFS_STEP = 0.25;
const BULWARK_RADIUS = 0.95;
const GRID_TOLERANCE = BFS_STEP + 0.02;
const GLYPH_INDEX: Readonly<Record<GlyphId, number>> = Object.freeze(
  Object.fromEntries(GLYPH_IDS.map((glyph, index) => [glyph, index])) as Record<GlyphId, number>,
);

function hypot(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function buildGrid(
  halfW: number,
  halfD: number,
  circles: readonly StaticCircle[],
  passRadius: number,
): BfsGrid {
  const nx = Math.max(1, Math.floor((2 * halfW) / BFS_STEP));
  const nz = Math.max(1, Math.floor((2 * halfD) / BFS_STEP));
  const centersX: number[] = [];
  const centersZ: number[] = [];
  for (let ix = 0; ix < nx; ix += 1) centersX.push(-halfW + (ix + 0.5) * BFS_STEP);
  for (let iz = 0; iz < nz; iz += 1) centersZ.push(-halfD + (iz + 0.5) * BFS_STEP);
  const walkable = new Uint8Array(nx * nz);
  const minX = -halfW + passRadius;
  const maxX = halfW - passRadius;
  const minZ = -halfD + passRadius;
  const maxZ = halfD - passRadius;
  for (let iz = 0; iz < nz; iz += 1) {
    const z = centersZ[iz] ?? 0;
    for (let ix = 0; ix < nx; ix += 1) {
      const x = centersX[ix] ?? 0;
      if (x < minX - 1e-9 || x > maxX + 1e-9 || z < minZ - 1e-9 || z > maxZ + 1e-9) continue;
      let blocked = false;
      for (const circle of circles) {
        if (Math.hypot(x - circle.x, z - circle.z) < circle.r + passRadius - 1e-9) {
          blocked = true;
          break;
        }
      }
      if (!blocked) walkable[iz * nx + ix] = 1;
    }
  }
  return { nx, nz, step: BFS_STEP, halfW, halfD, centersX, centersZ, walkable };
}

interface NearestCell {
  readonly index: number;
  readonly distance: number;
  readonly x: number;
  readonly z: number;
}

function nearestWalkableCell(grid: BfsGrid, point: Vec2): NearestCell | null {
  let bestIndex = -1;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestX = 0;
  let bestZ = 0;
  for (let iz = 0; iz < grid.nz; iz += 1) {
    const z = grid.centersZ[iz] ?? 0;
    for (let ix = 0; ix < grid.nx; ix += 1) {
      const index = iz * grid.nx + ix;
      if (grid.walkable[index] !== 1) continue;
      const x = grid.centersX[ix] ?? 0;
      const d = Math.hypot(x - point.x, z - point.z);
      if (d < bestDist) {
        bestDist = d;
        bestIndex = index;
        bestX = x;
        bestZ = z;
      }
    }
  }
  return bestIndex < 0 ? null : { index: bestIndex, distance: bestDist, x: bestX, z: bestZ };
}

function bfs(grid: BfsGrid, startIndex: number): Uint8Array {
  const visited = new Uint8Array(grid.nx * grid.nz);
  const queue: number[] = [startIndex];
  visited[startIndex] = 1;
  const { nx, nz } = grid;
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) continue;
    const ix = current % nx;
    const iz = Math.floor(current / nx);
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nix = ix + dx;
      const niz = iz + dz;
      if (nix < 0 || nix >= nx || niz < 0 || niz >= nz) continue;
      const next = niz * nx + nix;
      if (visited[next] === 1 || grid.walkable[next] !== 1) continue;
      visited[next] = 1;
      queue.push(next);
    }
  }
  return visited;
}

function reachableCellsWithin(
  grid: BfsGrid,
  visited: Uint8Array,
  point: Vec2,
  radius: number,
): { reachable: boolean; nearestDistance: number } {
  let nearest = Number.POSITIVE_INFINITY;
  for (let iz = 0; iz < grid.nz; iz += 1) {
    const z = grid.centersZ[iz] ?? 0;
    for (let ix = 0; ix < grid.nx; ix += 1) {
      const index = iz * grid.nx + ix;
      if (visited[index] !== 1) continue;
      const x = grid.centersX[ix] ?? 0;
      const d = Math.hypot(x - point.x, z - point.z);
      if (d < nearest) nearest = d;
    }
  }
  return { reachable: nearest <= radius + 1e-9, nearestDistance: nearest };
}

/**
 * Validate all C5 §3 layout and puzzle constraints, including clearance rules and
 * 0.25 u grid BFS reachability with player radius 0.55 (plus Bulwark route check in
 * Defend/Elite/Boss rooms). Returns a list of error strings (empty when valid).
 */
export function validateRoomLayout(
  layout: LayoutSpec,
  puzzle: PuzzleSpec | undefined,
  context: RoomLayoutValidationContext,
): string[] {
  const errors: string[] = [];
  const fail = (message: string): void => {
    errors.push(message);
  };
  const clear = roomLayoutClearances();
  const dims = roomDimensions(context.depth);
  if (dims === null) {
    fail(`unknown depth ${context.depth}`);
    return errors;
  }
  if (!isValidKindDepth(context.kind, context.depth)) {
    fail(`invalid room kind ${context.kind} for depth ${context.depth}`);
  }
  if (layout.halfW !== dims.halfW || layout.halfD !== dims.halfD) {
    fail(
      `dimensions ${layout.halfW}x${layout.halfD} do not match depth ${context.depth} (${dims.halfW}x${dims.halfD})`,
    );
  }
  const halfW = dims.halfW;
  const halfD = dims.halfD;
  const archetypes: Archetype[] = ["open", "grove", "twin_lanes", "ring"];
  if (!archetypes.includes(layout.archetype)) fail(`unknown archetype ${layout.archetype}`);
  if ((context.kind === "elite" || context.kind === "boss") && layout.archetype === "ring") {
    fail("ring archetype is not used for elite/boss rooms");
  }

  // Player spawns.
  const edge = halfW - 3;
  const expectedSpawns: Vec2[] = [
    { x: -edge, z: halfD - 2.2 },
    { x: -edge / 3, z: halfD - 2.2 },
    { x: edge / 3, z: halfD - 2.2 },
    { x: edge, z: halfD - 2.2 },
  ];
  if (layout.playerSpawns.length !== 4) {
    fail(`expected 4 player spawns, got ${layout.playerSpawns.length}`);
  }
  for (let i = 0; i < 4; i += 1) {
    const spawn = layout.playerSpawns[i];
    const expected = expectedSpawns[i];
    if (!spawn || !expected) continue;
    if (Math.abs(spawn.x - expected.x) > 1e-9 || Math.abs(spawn.z - expected.z) > 1e-9) {
      fail(`player spawn ${i} does not match the C5 formula`);
    }
  }

  // Static circles and props.
  const pillarCircles: StaticCircle[] = [];
  const propCircles: StaticCircle[] = [];
  const allowedKinds = new Set(["pillar", "hearth", "obelisk", "brazier"]);
  for (const circle of layout.staticCircles) {
    if (!Number.isFinite(circle.x) || !Number.isFinite(circle.z) || !Number.isFinite(circle.r)) {
      fail("static circle has non-finite values");
      continue;
    }
    if (circle.r <= 0) fail(`static circle has non-positive radius ${circle.r}`);
    if (!allowedKinds.has(circle.kind)) fail(`unknown static circle kind ${circle.kind}`);
    if (circle.kind === "pillar") pillarCircles.push(circle);
    else propCircles.push(circle);
  }

  const hearths = propCircles.filter((c) => c.kind === "hearth");
  const obelisks = propCircles.filter((c) => c.kind === "obelisk");
  const braziers = propCircles.filter((c) => c.kind === "brazier");
  if (context.kind === "defend") {
    if (hearths.length !== 1)
      fail(`defend room requires exactly one hearth, got ${hearths.length}`);
    if (obelisks.length > 0 || braziers.length > 0) fail("defend room has unexpected puzzle prop");
    const hearth = hearths[0];
    if (hearth) {
      if (Math.abs(hearth.r - 1.1) > 1e-9) fail(`hearth radius must be 1.1, got ${hearth.r}`);
      if (!layout.hearth || layout.hearth.x !== hearth.x || layout.hearth.z !== hearth.z) {
        fail("layout.hearth must match the hearth static circle");
      }
      if (Math.hypot(hearth.x, hearth.z) > 3.5 + 1e-9)
        fail("hearth must be within 3.5 u of center");
      if (Math.abs(hearth.x) > halfW - 4 + 1e-9 || Math.abs(hearth.z) > halfD - 4 + 1e-9) {
        fail("hearth must be at least 4.0 u inside bounds");
      }
    }
  } else if (hearths.length > 0 || layout.hearth !== undefined) {
    fail("hearth is only allowed in defend rooms");
  }

  if (context.kind === "puzzle_rune") {
    if (obelisks.length !== 1)
      fail(`rune room requires exactly one obelisk, got ${obelisks.length}`);
    if (braziers.length > 0) fail("rune room has unexpected brazier");
    const obelisk = obelisks[0];
    if (obelisk) {
      if (Math.abs(obelisk.r - 0.9) > 1e-9) fail(`obelisk radius must be 0.9, got ${obelisk.r}`);
      if (Math.hypot(obelisk.x, obelisk.z) > 2.5 + 1e-9) {
        fail("obelisk must be within 2.5 u of center");
      }
      if (Math.abs(obelisk.x) > halfW - 4 + 1e-9 || Math.abs(obelisk.z) > halfD - 4 + 1e-9) {
        fail("obelisk must be at least 4.0 u inside bounds");
      }
    }
  } else if (obelisks.length > 0) {
    fail("obelisk is only allowed in rune rooms");
  }

  if (context.kind === "puzzle_ember") {
    if (braziers.length !== 1)
      fail(`ember room requires exactly one brazier, got ${braziers.length}`);
    if (obelisks.length > 0) fail("ember room has unexpected obelisk");
    const brazier = braziers[0];
    if (brazier) {
      if (Math.abs(brazier.r - 0.9) > 1e-9) fail(`brazier radius must be 0.9, got ${brazier.r}`);
      if (Math.hypot(brazier.x, brazier.z) > 2.5 + 1e-9) {
        fail("brazier must be within 2.5 u of center");
      }
      if (Math.abs(brazier.x) > halfW - 4 + 1e-9 || Math.abs(brazier.z) > halfD - 4 + 1e-9) {
        fail("brazier must be at least 4.0 u inside bounds");
      }
    }
  } else if (braziers.length > 0) {
    fail("brazier is only allowed in ember rooms");
  }

  // Boss/elite spawn.
  const expectsBossSpawn = context.kind === "elite" || context.kind === "boss";
  if (expectsBossSpawn) {
    const expectedBossSpawn = { x: 0, z: -(halfD - 3.2) };
    if (
      !layout.bossSpawn ||
      Math.abs(layout.bossSpawn.x - expectedBossSpawn.x) > 1e-9 ||
      Math.abs(layout.bossSpawn.z - expectedBossSpawn.z) > 1e-9
    ) {
      fail("elite/boss room requires bossSpawn at (0, -(halfD-3.2))");
    }
  } else if (layout.bossSpawn !== undefined) {
    fail("bossSpawn is only allowed in elite/boss rooms");
  }

  // Portals.
  if (layout.portals.length < 6 || layout.portals.length > 8) {
    fail(`expected 6-8 portals, got ${layout.portals.length}`);
  }
  for (const portal of layout.portals) {
    if (!Number.isFinite(portal.x) || !Number.isFinite(portal.z)) {
      fail("portal has non-finite position");
      continue;
    }
    if (
      Math.abs(portal.x) > halfW - clear.portalBoundsClearance + 1e-9 ||
      Math.abs(portal.z) > halfD - clear.portalBoundsClearance + 1e-9
    ) {
      fail(`portal at (${portal.x}, ${portal.z}) violates bounds clearance`);
    }
    for (const spawn of layout.playerSpawns) {
      if (hypot(portal.x, portal.z, spawn.x, spawn.z) < clear.portalSpawnClearance - 1e-9) {
        fail(`portal at (${portal.x}, ${portal.z}) is within 3.5 u of a player spawn`);
      }
    }
    for (const circle of layout.staticCircles) {
      if (
        hypot(portal.x, portal.z, circle.x, circle.z) - circle.r <
        clear.portalPropClearance - 1e-9
      ) {
        fail(`portal at (${portal.x}, ${portal.z}) is within 2.5 u of a solid prop/pillar`);
      }
    }
  }

  // Anchor for ring validation.
  const anchor: Vec2 =
    propCircles[0] !== undefined ? { x: propCircles[0].x, z: propCircles[0].z } : { x: 0, z: 0 };

  // Pillar rules by archetype.
  const radiiOf = (predicate: (p: StaticCircle) => boolean): StaticCircle[] =>
    pillarCircles.filter(predicate);
  const inRange = (value: number, min: number, max: number): boolean =>
    value >= min - 1e-9 && value <= max + 1e-9;
  switch (layout.archetype) {
    case "open": {
      if (pillarCircles.length > 3)
        fail(`open room allows 0-3 pillars, got ${pillarCircles.length}`);
      for (const pillar of pillarCircles) {
        if (!inRange(pillar.r, 0.7, 1.0))
          fail(`open pillar radius must be 0.7-1.0, got ${pillar.r}`);
      }
      break;
    }
    case "grove": {
      if (pillarCircles.length < 5 || pillarCircles.length > 8) {
        fail(`grove room requires 5-8 pillars, got ${pillarCircles.length}`);
      }
      for (const pillar of pillarCircles) {
        if (!inRange(pillar.r, 0.7, 1.3))
          fail(`grove pillar radius must be 0.7-1.3, got ${pillar.r}`);
      }
      break;
    }
    case "twin_lanes": {
      if (pillarCircles.length < 6 || pillarCircles.length > 8) {
        fail(`twin_lanes room requires 6-8 pillars, got ${pillarCircles.length}`);
      }
      const left = radiiOf((p) => p.x < 0);
      const right = radiiOf((p) => p.x >= 0);
      if (left.length < 3 || left.length > 4) {
        fail(`twin_lanes left cluster must have 3-4 pillars, got ${left.length}`);
      }
      if (right.length < 3 || right.length > 4) {
        fail(`twin_lanes right cluster must have 3-4 pillars, got ${right.length}`);
      }
      for (const pillar of pillarCircles) {
        if (!inRange(pillar.r, 0.7, 1.2)) {
          fail(`twin_lanes pillar radius must be 0.7-1.2, got ${pillar.r}`);
        }
        const clusterX = (pillar.x < 0 ? -1 : 1) * 0.42 * halfW;
        if (Math.abs(pillar.x - clusterX) > 1.6 + 1e-9) {
          fail(`twin_lanes pillar x ${pillar.x} is not near ±0.42*halfW`);
        }
      }
      if (left.length > 0 && right.length > 0) {
        const leftEdge = Math.max(...left.map((p) => p.x + p.r));
        const rightEdge = Math.min(...right.map((p) => p.x - p.r));
        if (rightEdge - leftEdge < 3.2 - 1e-9) {
          fail(`twin_lanes central lane must be >= 3.2 u, got ${rightEdge - leftEdge}`);
        }
      }
      break;
    }
    case "ring": {
      if (pillarCircles.length < 5 || pillarCircles.length > 7) {
        fail(`ring room requires 5-7 pillars, got ${pillarCircles.length}`);
      }
      const angles: number[] = [];
      for (const pillar of pillarCircles) {
        if (!inRange(pillar.r, 0.7, 1.0))
          fail(`ring pillar radius must be 0.7-1.0, got ${pillar.r}`);
        const dist = hypot(pillar.x, pillar.z, anchor.x, anchor.z);
        if (!inRange(dist, 4.0, 5.2)) fail(`ring pillar radius ${dist} outside 4.0-5.2`);
        angles.push(Math.atan2(pillar.z - anchor.z, pillar.x - anchor.x));
      }
      angles.sort((a, b) => a - b);
      let maxGap = 0;
      for (let i = 0; i < angles.length; i += 1) {
        const current = angles[i] ?? 0;
        const next = i + 1 < angles.length ? (angles[i + 1] ?? 0) : (angles[0] ?? 0) + Math.PI * 2;
        maxGap = Math.max(maxGap, next - current);
      }
      if (angles.length > 0 && maxGap < (55 * Math.PI) / 180 - 1e-9) {
        fail(`ring room requires an angular gap >= 55°, got ${(maxGap * 180) / Math.PI}`);
      }
      break;
    }
  }

  // General pillar clearances.
  for (const pillar of pillarCircles) {
    if (Math.abs(pillar.x) > halfW - pillar.r - clear.pillarWallClearance + 1e-9) {
      fail(`pillar at (${pillar.x}, ${pillar.z}) violates wall clearance`);
    }
    if (Math.abs(pillar.z) > halfD - pillar.r - clear.pillarWallClearance + 1e-9) {
      fail(`pillar at (${pillar.x}, ${pillar.z}) violates wall clearance`);
    }
    for (const prop of propCircles) {
      if (
        hypot(pillar.x, pillar.z, prop.x, prop.z) - pillar.r - prop.r <
        clear.pillarPropGap - 1e-9
      ) {
        fail(`pillar at (${pillar.x}, ${pillar.z}) is within 2.4 u of a solid prop`);
      }
    }
    for (const spawn of layout.playerSpawns) {
      if (hypot(pillar.x, pillar.z, spawn.x, spawn.z) - pillar.r < clear.pillarSpawnGap - 1e-9) {
        fail(`pillar at (${pillar.x}, ${pillar.z}) is within 1.6 u of a spawn`);
      }
    }
    for (const portal of layout.portals) {
      if (hypot(pillar.x, pillar.z, portal.x, portal.z) - pillar.r < clear.pillarPortalGap - 1e-9) {
        fail(`pillar at (${pillar.x}, ${pillar.z}) is within 2.5 u of a portal`);
      }
    }
  }
  for (let i = 0; i < pillarCircles.length; i += 1) {
    const a = pillarCircles[i];
    if (!a) continue;
    for (let j = i + 1; j < pillarCircles.length; j += 1) {
      const b = pillarCircles[j];
      if (!b) continue;
      if (hypot(a.x, a.z, b.x, b.z) - a.r - b.r < clear.pillarPillarGap - 1e-9) {
        fail(`pillars ${i} and ${j} are closer than 2.4 u edge gap`);
      }
    }
  }

  // Puzzle constraints.
  validatePuzzle(
    layout,
    puzzle,
    context,
    propCircles,
    [obelisks[0], braziers[0]],
    halfW,
    halfD,
    fail,
  );

  // BFS reachability with player radius.
  const grid = buildGrid(halfW, halfD, layout.staticCircles, 0.55);
  const spawnCells = layout.playerSpawns.map((spawn) => nearestWalkableCell(grid, spawn));
  if (spawnCells.some((cell) => cell === null)) {
    fail("a player spawn has no nearby walkable cell");
  } else {
    const first = spawnCells[0];
    if (first) {
      const visited = bfs(grid, first.index);
      for (let i = 0; i < spawnCells.length; i += 1) {
        const cell = spawnCells[i];
        if (cell && visited[cell.index] !== 1)
          fail(`player spawn ${i} is unreachable from spawn 0`);
      }
      const portalCells = layout.portals.map((portal) => ({
        portal,
        cell: nearestWalkableCell(grid, portal),
      }));
      for (const { portal, cell } of portalCells) {
        if (cell === null) {
          fail(`portal at (${portal.x}, ${portal.z}) has no walkable cell`);
          continue;
        }
        if (visited[cell.index] !== 1) {
          fail(`portal at (${portal.x}, ${portal.z}) is not reachable from player spawns`);
        }
        if (cell.distance > 1.5 + GRID_TOLERANCE) {
          fail(
            `portal at (${portal.x}, ${portal.z}) has no walkable cell within interaction range`,
          );
        }
      }
      if (puzzle?.kind === "rune") {
        for (const pad of puzzle.pads) {
          const check = reachableCellsWithin(
            grid,
            visited,
            pad,
            RUNE_RELAY_CONFIG.padRadius + GRID_TOLERANCE,
          );
          if (!check.reachable) fail(`pad at (${pad.x}, ${pad.z}) is not reachable`);
        }
        const obelisk = puzzle.obelisk;
        const check = reachableCellsWithin(grid, visited, obelisk, 0.9 + 0.55 + GRID_TOLERANCE);
        if (!check.reachable) fail("obelisk is not reachable");
      }
      if (puzzle?.kind === "ember") {
        for (const socket of puzzle.sockets) {
          const check = reachableCellsWithin(
            grid,
            visited,
            socket,
            EMBER_DELIVERY_CONFIG.depositRadius + GRID_TOLERANCE,
          );
          if (!check.reachable) fail(`socket at (${socket.x}, ${socket.z}) is not reachable`);
        }
        const check = reachableCellsWithin(
          grid,
          visited,
          puzzle.brazier,
          EMBER_DELIVERY_CONFIG.pickupRadius + 0.55 + GRID_TOLERANCE,
        );
        if (!check.reachable) fail("ember spawn/brazier is not reachable");
      }
      for (const circle of propCircles) {
        const check = reachableCellsWithin(
          grid,
          visited,
          { x: circle.x, z: circle.z },
          circle.r + 0.55 + GRID_TOLERANCE,
        );
        if (!check.reachable) fail(`solid prop (${circle.kind}) is not reachable`);
      }
    }
  }

  // Bulwark route check in Defend / Elite / Boss rooms.
  if (context.kind === "defend" || context.kind === "elite" || context.kind === "boss") {
    const heavyGrid = buildGrid(halfW, halfD, layout.staticCircles, BULWARK_RADIUS);
    const northPoint = { x: 0, z: -(halfD - 3.2) };
    const startCell = nearestWalkableCell(heavyGrid, northPoint);
    if (startCell === null) {
      fail("no walkable cell near the north area for a Bulwark-sized actor");
    } else {
      const visitedHeavy = bfs(heavyGrid, startCell.index);
      const target = context.kind === "defend" ? (layout.hearth ?? anchor) : anchor;
      const radius =
        context.kind === "defend"
          ? 1.1 + BULWARK_RADIUS + GRID_TOLERANCE
          : BULWARK_RADIUS + GRID_TOLERANCE;
      const check = reachableCellsWithin(heavyGrid, visitedHeavy, target, radius);
      if (!check.reachable) fail("no Bulwark-sized route from north area to the anchor");
    }
  }

  return errors;
}

function validatePuzzle(
  layout: LayoutSpec,
  puzzle: PuzzleSpec | undefined,
  context: RoomLayoutValidationContext,
  propCircles: readonly StaticCircle[],
  anchors: readonly (StaticCircle | undefined)[],
  halfW: number,
  halfD: number,
  fail: (message: string) => void,
): void {
  const clear = roomLayoutClearances();
  if (context.kind === "puzzle_rune") {
    if (!puzzle) {
      fail("rune room requires a rune PuzzleSpec");
      return;
    }
    if (puzzle.kind !== "rune") {
      fail("rune room puzzle must have kind rune");
      return;
    }
    const obelisk = anchors[0];
    if (
      obelisk !== undefined &&
      (Math.abs(puzzle.obelisk.x - obelisk.x) > 1e-9 ||
        Math.abs(puzzle.obelisk.z - obelisk.z) > 1e-9)
    ) {
      fail("rune puzzle obelisk must match the obelisk static circle");
    }
    const expectedPads = context.playerCount >= 3 ? 5 : 4;
    const expectedSequence = context.playerCount >= 3 ? 4 : 3;
    if (puzzle.pads.length !== expectedPads) {
      fail(`expected ${expectedPads} rune pads, got ${puzzle.pads.length}`);
    }
    if (puzzle.sequence.length !== expectedSequence) {
      fail(`expected sequence length ${expectedSequence}, got ${puzzle.sequence.length}`);
    }
    const glyphSet = new Set<GlyphId>();
    let previousOrder = -1;
    for (const pad of puzzle.pads) {
      if (glyphSet.has(pad.glyph)) fail(`duplicate rune pad glyph ${pad.glyph}`);
      glyphSet.add(pad.glyph);
      const order = GLYPH_INDEX[pad.glyph] ?? -1;
      if (order < previousOrder) fail("rune pads must be stored in deterministic glyph order");
      previousOrder = order;
      if (
        Math.abs(pad.x) > halfW - clear.runePadMargin + 1e-9 ||
        Math.abs(pad.z) > halfD - clear.runePadMargin + 1e-9
      ) {
        fail(`rune pad at (${pad.x}, ${pad.z}) violates bounds margin 1.5`);
      }
      for (const spawn of layout.playerSpawns) {
        if (hypot(pad.x, pad.z, spawn.x, spawn.z) < clear.runePadSpawnClearance - 1e-9) {
          fail(`rune pad at (${pad.x}, ${pad.z}) is within 2.5 u of a spawn`);
        }
      }
      for (const portal of layout.portals) {
        if (hypot(pad.x, pad.z, portal.x, portal.z) < clear.runePadPortalClearance - 1e-9) {
          fail(`rune pad at (${pad.x}, ${pad.z}) is within 2.0 u of a portal`);
        }
      }
      for (const circle of layout.staticCircles) {
        if (
          hypot(pad.x, pad.z, circle.x, circle.z) - circle.r <
          clear.runePadStaticEdgeClearance - 1e-9
        ) {
          fail(`rune pad at (${pad.x}, ${pad.z}) is within 1.5 u of a static circle edge`);
        }
      }
    }
    for (let i = 0; i < puzzle.pads.length; i += 1) {
      const a = puzzle.pads[i];
      if (!a) continue;
      for (let j = i + 1; j < puzzle.pads.length; j += 1) {
        const b = puzzle.pads[j];
        if (!b) continue;
        if (hypot(a.x, a.z, b.x, b.z) < clear.runePadSpacing - 1e-9) {
          fail(`rune pads ${i} and ${j} are closer than 4.0 u`);
        }
      }
    }
    const seqSeen = new Set<GlyphId>();
    for (const glyph of puzzle.sequence) {
      if (!glyphSet.has(glyph)) fail(`sequence glyph ${glyph} is not placed on a pad`);
      if (seqSeen.has(glyph)) fail(`duplicate sequence glyph ${glyph}`);
      seqSeen.add(glyph);
    }
    return;
  }
  if (context.kind === "puzzle_ember") {
    if (!puzzle) {
      fail("ember room requires an ember PuzzleSpec");
      return;
    }
    if (puzzle.kind !== "ember") {
      fail("ember room puzzle must have kind ember");
      return;
    }
    const brazier = anchors[1];
    if (
      brazier !== undefined &&
      (Math.abs(puzzle.brazier.x - brazier.x) > 1e-9 ||
        Math.abs(puzzle.brazier.z - brazier.z) > 1e-9)
    ) {
      fail("ember puzzle brazier must match the brazier static circle");
    }
    const expected = context.playerCount >= 3 ? 3 : 2;
    if (puzzle.sockets.length !== expected) {
      fail(`expected ${expected} ember sockets, got ${puzzle.sockets.length}`);
    }
    if (puzzle.embers.length !== expected) {
      fail(`expected ${expected} embers, got ${puzzle.embers.length}`);
    }
    const glyphSet = new Set<GlyphId>();
    const socketIds = new Set<number>();
    let previousOrder = -1;
    for (const socket of puzzle.sockets) {
      if (glyphSet.has(socket.glyph)) fail(`duplicate socket glyph ${socket.glyph}`);
      glyphSet.add(socket.glyph);
      if (socketIds.has(socket.id)) fail(`duplicate socket id ${socket.id}`);
      socketIds.add(socket.id);
      const order = GLYPH_INDEX[socket.glyph] ?? -1;
      if (order < previousOrder) fail("sockets must be stored in deterministic glyph order");
      previousOrder = order;
      if (
        Math.abs(socket.x) > halfW - clear.emberSocketMargin + 1e-9 ||
        Math.abs(socket.z) > halfD - clear.emberSocketMargin + 1e-9
      ) {
        fail(`socket at (${socket.x}, ${socket.z}) violates bounds margin 1.5`);
      }
      if (
        hypot(socket.x, socket.z, puzzle.brazier.x, puzzle.brazier.z) <
        clear.emberSocketBrazierClearance - 1e-9
      ) {
        fail(`socket at (${socket.x}, ${socket.z}) is within 6.0 u of the brazier`);
      }
      for (const spawn of layout.playerSpawns) {
        if (hypot(socket.x, socket.z, spawn.x, spawn.z) < clear.emberSocketSpawnClearance - 1e-9) {
          fail(`socket at (${socket.x}, ${socket.z}) is within 2.0 u of a spawn`);
        }
      }
      for (const portal of layout.portals) {
        if (
          hypot(socket.x, socket.z, portal.x, portal.z) <
          clear.emberSocketPortalClearance - 1e-9
        ) {
          fail(`socket at (${socket.x}, ${socket.z}) is within 2.0 u of a portal`);
        }
      }
      for (const circle of layout.staticCircles) {
        if (
          hypot(socket.x, socket.z, circle.x, circle.z) - circle.r <
          clear.emberSocketStaticEdgeClearance - 1e-9
        ) {
          fail(`socket at (${socket.x}, ${socket.z}) is within 2.0 u of a static circle edge`);
        }
      }
    }
    for (let i = 0; i < puzzle.sockets.length; i += 1) {
      const a = puzzle.sockets[i];
      if (!a) continue;
      for (let j = i + 1; j < puzzle.sockets.length; j += 1) {
        const b = puzzle.sockets[j];
        if (!b) continue;
        if (hypot(a.x, a.z, b.x, b.z) < clear.emberSocketSpacing - 1e-9) {
          fail(`sockets ${i} and ${j} are closer than 3.5 u`);
        }
      }
    }
    const emberIds = new Set<number>();
    const boundSockets = new Set<number>();
    for (const ember of puzzle.embers) {
      if (emberIds.has(ember.id)) fail(`duplicate ember id ${ember.id}`);
      emberIds.add(ember.id);
      if (!socketIds.has(ember.socketId))
        fail(`ember ${ember.id} references unknown socket ${ember.socketId}`);
      if (boundSockets.has(ember.socketId)) fail(`socket ${ember.socketId} has multiple embers`);
      boundSockets.add(ember.socketId);
      const boundSocket = puzzle.sockets.find((s) => s.id === ember.socketId);
      if (boundSocket && boundSocket.glyph !== ember.glyph) {
        fail(`ember ${ember.id} glyph does not match its socket`);
      }
    }
    void propCircles;
    return;
  }
  if (puzzle !== undefined) fail(`${context.kind} room must not include a puzzle spec`);
}
