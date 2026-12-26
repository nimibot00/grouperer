import type { GlyphId } from "@grouperer/protocol";
import { GLYPH_IDS } from "@grouperer/protocol";
import { emberCountFor, runePadCount, runeSequenceLength } from "../content/puzzle.js";
import type { Rng } from "../rng.js";
import { rngForStream } from "../rng.js";
import {
  EMBER_SOCKET_BRAZIER_CLEARANCE,
  EMBER_SOCKET_MARGIN,
  EMBER_SOCKET_PORTAL_CLEARANCE,
  EMBER_SOCKET_SPACING,
  EMBER_SOCKET_SPAWN_CLEARANCE,
  EMBER_SOCKET_STATIC_EDGE_CLEARANCE,
  PILLAR_WALL_CLEARANCE,
  RUNE_PAD_MARGIN,
  RUNE_PAD_PORTAL_CLEARANCE,
  RUNE_PAD_SPACING,
  RUNE_PAD_SPAWN_CLEARANCE,
  RUNE_PAD_STATIC_EDGE_CLEARANCE,
} from "./room-clearances.js";
import {
  generatePortalCandidates,
  getRoomFallback,
  makeSpawns,
  pillarPlacementOk,
  propCircle,
} from "./room-fallbacks.js";
import type {
  Archetype,
  EmberPuzzleSpec,
  EmberSocketSpec,
  EmberSpec,
  LayoutRoomKind,
  LayoutSpec,
  PuzzleSpec,
  RunePadSpec,
  RunePuzzleSpec,
  StaticCircle,
  Vec2,
} from "./roomTypes.js";
import { isValidKindDepth, roomDimensions } from "./roomTypes.js";
import { validateRoomLayout } from "./roomValidation.js";

export type { LayoutRoomKind } from "./roomTypes.js";
export type { RoomLayoutValidationContext } from "./roomValidation.js";
export { validateRoomLayout } from "./roomValidation.js";

const ARCHETYPES: readonly Archetype[] = ["open", "grove", "twin_lanes", "ring"];

export const ARCHETYPE_WEIGHTS: Readonly<
  Record<LayoutRoomKind, Readonly<Record<Archetype, number>>>
> = Object.freeze({
  attack: Object.freeze({ open: 35, grove: 30, twin_lanes: 20, ring: 15 }),
  defend: Object.freeze({ open: 10, grove: 20, twin_lanes: 30, ring: 40 }),
  puzzle_rune: Object.freeze({ open: 30, grove: 30, twin_lanes: 20, ring: 20 }),
  puzzle_ember: Object.freeze({ open: 30, grove: 30, twin_lanes: 20, ring: 20 }),
  elite: Object.freeze({ open: 40, grove: 30, twin_lanes: 30, ring: 0 }),
  boss: Object.freeze({ open: 40, grove: 30, twin_lanes: 30, ring: 0 }),
});

export const DEFAULT_ROOM_LAYOUT_ATTEMPTS = 50;

const GLYPH_ORDER: Readonly<Record<GlyphId, number>> = Object.freeze(
  Object.fromEntries(GLYPH_IDS.map((glyph, index) => [glyph, index])) as Record<GlyphId, number>,
);

export interface RoomLayoutLogEntry {
  readonly event: "room.layout_fallback";
  readonly seed: string;
  readonly nodeId: string;
  readonly generator: "layout";
  readonly failedConstraint: "layout_fallback";
}

export interface GenerateRoomLayoutInput {
  readonly runSeed: string;
  readonly nodeId: string;
  readonly kind: LayoutRoomKind;
  readonly depth: number;
  readonly playerCount: number;
}

export interface GenerateRoomLayoutOptions {
  /** Layout+puzzle attempts before the canonical fallback (default 50). */
  readonly maxAttempts?: number;
  readonly onLog?: (entry: RoomLayoutLogEntry) => void;
}

export interface RoomLayoutGenerationResult {
  readonly layout: LayoutSpec;
  readonly puzzle?: PuzzleSpec;
  readonly fallbackUsed: boolean;
  readonly logs: readonly RoomLayoutLogEntry[];
  readonly attempts: number;
}

interface AttemptResult {
  readonly layout: LayoutSpec;
  readonly puzzle?: PuzzleSpec;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hypot(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function sortGlyphs(glyphs: readonly GlyphId[]): GlyphId[] {
  return [...glyphs].sort((a, b) => (GLYPH_ORDER[a] ?? 0) - (GLYPH_ORDER[b] ?? 0));
}

function sampleAnchor(rng: Rng, halfW: number, halfD: number, ruleRadius: number): Vec2 {
  if (ruleRadius <= 0) return { x: 0, z: 0 };
  const angle = rng.range(0, Math.PI * 2);
  const distance = rng.range(0, ruleRadius);
  const x = clamp(Math.cos(angle) * distance, -(halfW - 4), halfW - 4);
  const z = clamp(Math.sin(angle) * distance, -(halfD - 4), halfD - 4);
  return { x, z };
}

function anchorRuleRadius(kind: LayoutRoomKind): number {
  if (kind === "defend") return 3.5;
  if (kind === "puzzle_rune" || kind === "puzzle_ember") return 2.5;
  return 0;
}

function tryPlacePillar(
  r: number,
  maxTries: number,
  samplePoint: () => Vec2,
  halfW: number,
  halfD: number,
  pillars: readonly StaticCircle[],
  props: readonly StaticCircle[],
  spawns: readonly Vec2[],
  portals: readonly Vec2[],
): StaticCircle | null {
  for (let tries = 0; tries < maxTries; tries += 1) {
    const point = samplePoint();
    const candidate: StaticCircle = {
      x: clamp(point.x, -(halfW - r - PILLAR_WALL_CLEARANCE), halfW - r - PILLAR_WALL_CLEARANCE),
      z: clamp(point.z, -(halfD - r - PILLAR_WALL_CLEARANCE), halfD - r - PILLAR_WALL_CLEARANCE),
      r,
      kind: "pillar",
    };
    if (pillarPlacementOk(candidate, halfW, halfD, pillars, props, spawns, portals)) {
      return candidate;
    }
  }
  return null;
}

function generatePillars(
  archetype: Archetype,
  rng: Rng,
  anchor: Vec2,
  halfW: number,
  halfD: number,
  props: readonly StaticCircle[],
  spawns: readonly Vec2[],
  portals: readonly Vec2[],
): StaticCircle[] | null {
  const pillars: StaticCircle[] = [];
  const uniformPoint =
    (r: number): (() => Vec2) =>
    () => ({
      x: rng.range(-(halfW - r - PILLAR_WALL_CLEARANCE), halfW - r - PILLAR_WALL_CLEARANCE),
      z: rng.range(-(halfD - r - PILLAR_WALL_CLEARANCE), halfD - r - PILLAR_WALL_CLEARANCE),
    });

  if (archetype === "open" || archetype === "grove") {
    const count = archetype === "open" ? rng.int(4) : 5 + rng.int(4);
    const minR = 0.7;
    const maxR = archetype === "open" ? 1.0 : 1.3;
    for (let i = 0; i < count; i += 1) {
      const r = rng.range(minR, maxR);
      const placed = tryPlacePillar(
        r,
        250,
        uniformPoint(r),
        halfW,
        halfD,
        pillars,
        props,
        spawns,
        portals,
      );
      if (placed === null) return null;
      pillars.push(placed);
    }
    return pillars;
  }

  if (archetype === "twin_lanes") {
    for (const side of [-1, 1] as const) {
      const clusterX = side * 0.42 * halfW;
      const clusterSize = 3 + rng.int(2);
      for (let i = 0; i < clusterSize; i += 1) {
        const r = rng.range(0.7, 1.2);
        const placed = tryPlacePillar(
          r,
          500,
          () => {
            const x = clusterX + rng.range(-1.5, 1.5);
            const z = rng.range(
              -(halfD - r - PILLAR_WALL_CLEARANCE),
              halfD - r - PILLAR_WALL_CLEARANCE,
            );
            return { x, z };
          },
          halfW,
          halfD,
          pillars,
          props,
          spawns,
          portals,
        );
        if (placed === null) return null;
        const laneOk =
          side < 0 ? placed.x + placed.r <= -1.6 + 1e-9 : placed.x - placed.r >= 1.6 - 1e-9;
        if (!laneOk) return null;
        pillars.push(placed);
      }
    }
    return pillars;
  }

  // ring: 5-7 pillars on a 4.0-5.2 radius ring around the anchor, one gap >= 55°.
  // Try several seeded ring variations within the attempt before rejecting it.
  const smallRoom = halfD < 9.2;
  for (let variation = 0; variation < 16; variation += 1) {
    const n = smallRoom ? 5 + rng.int(2) : 5 + rng.int(3);
    const maxRingR = Math.min(
      5.2,
      halfW - 0.85 - PILLAR_WALL_CLEARANCE - Math.abs(anchor.x),
      halfD - 0.85 - PILLAR_WALL_CLEARANCE - Math.abs(anchor.z),
    );
    if (maxRingR < 4.0) return null;
    const ringR = smallRoom
      ? rng.range(4.25, Math.min(maxRingR, 4.3))
      : maxRingR - rng.range(0, Math.min(0.15, maxRingR - 4.0));
    const radii: number[] = [];
    for (let i = 0; i < n; i += 1) radii.push(rng.range(0.7, smallRoom ? 0.72 : 0.8));
    const startAngle = rng.range(0, Math.PI * 2);
    const gapsDeg = new Array<number>(n).fill(360 / n);
    if (n === 7) {
      const bigGap = rng.range(56, 62);
      gapsDeg[0] = bigGap;
      const rest = (360 - bigGap) / (n - 1);
      for (let i = 1; i < n; i += 1) gapsDeg[i] = rest;
    }
    const variationPillars: StaticCircle[] = [];
    let angle = startAngle;
    let ok = true;
    for (let i = 0; i < n; i += 1) {
      const r = radii[i] ?? 0.7;
      const candidate: StaticCircle = {
        x: anchor.x + Math.cos(angle) * ringR,
        z: anchor.z + Math.sin(angle) * ringR,
        r,
        kind: "pillar",
      };
      if (
        !pillarPlacementOk(
          candidate,
          halfW,
          halfD,
          [...pillars, ...variationPillars],
          props,
          spawns,
          portals,
        )
      ) {
        ok = false;
        break;
      }
      variationPillars.push(candidate);
      angle += ((gapsDeg[i] ?? 0) * Math.PI) / 180;
    }
    if (ok) return [...pillars, ...variationPillars];
  }
  return null;
}

function generateRunePuzzle(
  rng: Rng,
  anchor: Vec2,
  halfW: number,
  halfD: number,
  spawns: readonly Vec2[],
  portals: readonly Vec2[],
  staticCircles: readonly StaticCircle[],
  playerCount: number,
): RunePuzzleSpec | null {
  const padCount = runePadCount(playerCount);
  const seqLength = runeSequenceLength(playerCount);
  const glyphs = sortGlyphs(rng.shuffle(GLYPH_IDS).slice(0, padCount));
  const pads: RunePadSpec[] = [];
  for (const glyph of glyphs) {
    let chosen: Vec2 | null = null;
    for (let tries = 0; tries < 900; tries += 1) {
      const x = rng.range(-(halfW - RUNE_PAD_MARGIN), halfW - RUNE_PAD_MARGIN);
      const z = rng.range(-(halfD - RUNE_PAD_MARGIN), halfD - RUNE_PAD_MARGIN);
      let ok = true;
      for (const spawn of spawns) {
        if (hypot(x, z, spawn.x, spawn.z) < RUNE_PAD_SPAWN_CLEARANCE) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (const portal of portals) {
          if (hypot(x, z, portal.x, portal.z) < RUNE_PAD_PORTAL_CLEARANCE) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        for (const circle of staticCircles) {
          if (hypot(x, z, circle.x, circle.z) - circle.r < RUNE_PAD_STATIC_EDGE_CLEARANCE) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        for (const pad of pads) {
          if (hypot(x, z, pad.x, pad.z) < RUNE_PAD_SPACING) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        chosen = { x, z };
        break;
      }
    }
    if (chosen === null) return null;
    pads.push({ x: chosen.x, z: chosen.z, glyph });
  }
  const sequence = rng.shuffle(glyphs).slice(0, seqLength);
  return { kind: "rune", obelisk: anchor, pads, sequence };
}

function generateEmberPuzzle(
  rng: Rng,
  anchor: Vec2,
  halfW: number,
  halfD: number,
  spawns: readonly Vec2[],
  portals: readonly Vec2[],
  staticCircles: readonly StaticCircle[],
  playerCount: number,
): EmberPuzzleSpec | null {
  const count = emberCountFor(playerCount);
  const glyphs = sortGlyphs(rng.shuffle(GLYPH_IDS).slice(0, count));
  const sockets: EmberSocketSpec[] = [];
  for (let index = 0; index < glyphs.length; index += 1) {
    const glyph = glyphs[index];
    if (glyph === undefined) return null;
    let chosen: Vec2 | null = null;
    for (let tries = 0; tries < 900; tries += 1) {
      const x = rng.range(-(halfW - EMBER_SOCKET_MARGIN), halfW - EMBER_SOCKET_MARGIN);
      const z = rng.range(-(halfD - EMBER_SOCKET_MARGIN), halfD - EMBER_SOCKET_MARGIN);
      if (hypot(x, z, anchor.x, anchor.z) < EMBER_SOCKET_BRAZIER_CLEARANCE) continue;
      let ok = true;
      for (const spawn of spawns) {
        if (hypot(x, z, spawn.x, spawn.z) < EMBER_SOCKET_SPAWN_CLEARANCE) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (const portal of portals) {
          if (hypot(x, z, portal.x, portal.z) < EMBER_SOCKET_PORTAL_CLEARANCE) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        for (const circle of staticCircles) {
          if (hypot(x, z, circle.x, circle.z) - circle.r < EMBER_SOCKET_STATIC_EDGE_CLEARANCE) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        for (const socket of sockets) {
          if (hypot(x, z, socket.x, socket.z) < EMBER_SOCKET_SPACING) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        chosen = { x, z };
        break;
      }
    }
    if (chosen === null) return null;
    sockets.push({ id: index, x: chosen.x, z: chosen.z, glyph });
  }
  const embers: EmberSpec[] = sockets.map((socket) => ({
    id: socket.id,
    socketId: socket.id,
    glyph: socket.glyph,
  }));
  return { kind: "ember", brazier: anchor, sockets, embers };
}

function tryGenerateAttempt(
  rngLayout: Rng,
  rngPuzzle: Rng,
  input: GenerateRoomLayoutInput,
  halfW: number,
  halfD: number,
): AttemptResult | null {
  const { kind, depth, playerCount } = input;
  const weights = ARCHETYPE_WEIGHTS[kind];
  const archetype = rngLayout.weightedPick(ARCHETYPES, (a) => weights[a]);
  const spawns = makeSpawns(halfW, halfD);
  const ruleRadius = anchorRuleRadius(kind);
  let anchorRadius = ruleRadius;
  if (archetype === "ring") {
    const ringAnchorCap = Math.max(0, Math.min(halfW, halfD) - 0.85 - PILLAR_WALL_CLEARANCE - 5.2);
    anchorRadius = Math.min(ruleRadius, ringAnchorCap);
  }
  const anchor = sampleAnchor(rngLayout, halfW, halfD, anchorRadius);
  const props: StaticCircle[] = [];
  if (kind === "defend") props.push(propCircle("hearth", anchor));
  if (kind === "puzzle_rune") props.push(propCircle("obelisk", anchor));
  if (kind === "puzzle_ember") props.push(propCircle("brazier", anchor));

  const portals = generatePortalCandidates(rngLayout, halfW, halfD, spawns, props);
  if (portals.length < 6 || portals.length > 8) return null;

  const pillars = generatePillars(
    archetype,
    rngLayout,
    anchor,
    halfW,
    halfD,
    props,
    spawns,
    portals,
  );
  if (pillars === null) return null;

  const staticCircles: StaticCircle[] = [...props, ...pillars];
  const layout: LayoutSpec = {
    archetype,
    halfW,
    halfD,
    staticCircles,
    playerSpawns: spawns,
    portals,
    ...(kind === "defend" ? { hearth: anchor } : {}),
    ...(kind === "elite" || kind === "boss" ? { bossSpawn: { x: 0, z: -(halfD - 3.2) } } : {}),
  };
  let puzzle: PuzzleSpec | undefined;
  if (kind === "puzzle_rune") {
    const rune = generateRunePuzzle(
      rngPuzzle,
      anchor,
      halfW,
      halfD,
      spawns,
      portals,
      staticCircles,
      playerCount,
    );
    if (rune === null) return null;
    puzzle = rune;
  } else if (kind === "puzzle_ember") {
    const ember = generateEmberPuzzle(
      rngPuzzle,
      anchor,
      halfW,
      halfD,
      spawns,
      portals,
      staticCircles,
      playerCount,
    );
    if (ember === null) return null;
    puzzle = ember;
  }
  const errors = validateRoomLayout(layout, puzzle, { kind, depth, playerCount });
  if (errors.length > 0) return null;
  return { layout, ...(puzzle !== undefined ? { puzzle } : {}) };
}

function deepFreezeRoom(room: AttemptResult): AttemptResult {
  const spawns = room.layout.playerSpawns.map((p) => Object.freeze({ x: p.x, z: p.z }));
  const portals = room.layout.portals.map((p) => Object.freeze({ x: p.x, z: p.z }));
  const circles = room.layout.staticCircles.map((c) =>
    Object.freeze({ x: c.x, z: c.z, r: c.r, kind: c.kind }),
  );
  const layout: LayoutSpec = Object.freeze({
    archetype: room.layout.archetype,
    halfW: room.layout.halfW,
    halfD: room.layout.halfD,
    staticCircles: Object.freeze(circles),
    playerSpawns: Object.freeze(spawns),
    portals: Object.freeze(portals),
    ...(room.layout.hearth !== undefined
      ? { hearth: Object.freeze({ x: room.layout.hearth.x, z: room.layout.hearth.z }) }
      : {}),
    ...(room.layout.bossSpawn !== undefined
      ? { bossSpawn: Object.freeze({ x: room.layout.bossSpawn.x, z: room.layout.bossSpawn.z }) }
      : {}),
  });
  if (room.puzzle === undefined) return { layout };
  if (room.puzzle.kind === "rune") {
    const pads = room.puzzle.pads.map((pad) =>
      Object.freeze({ x: pad.x, z: pad.z, glyph: pad.glyph }),
    );
    const puzzle: RunePuzzleSpec = Object.freeze({
      kind: "rune",
      obelisk: Object.freeze({ x: room.puzzle.obelisk.x, z: room.puzzle.obelisk.z }),
      pads: Object.freeze(pads),
      sequence: Object.freeze([...room.puzzle.sequence]),
    });
    return { layout, puzzle };
  }
  const sockets = room.puzzle.sockets.map((socket) =>
    Object.freeze({ id: socket.id, x: socket.x, z: socket.z, glyph: socket.glyph }),
  );
  const embers = room.puzzle.embers.map((ember) =>
    Object.freeze({ id: ember.id, socketId: ember.socketId, glyph: ember.glyph }),
  );
  const puzzle: EmberPuzzleSpec = Object.freeze({
    kind: "ember",
    brazier: Object.freeze({ x: room.puzzle.brazier.x, z: room.puzzle.brazier.z }),
    sockets: Object.freeze(sockets),
    embers: Object.freeze(embers),
  });
  return { layout, puzzle };
}

/**
 * Generate a room layout + puzzle components from `(runSeed, nodeId, kind, depth, playerCount)`.
 * Uses independent `layout` and `puzzle` streams; rerolls layout+puzzle up to maxAttempts (50)
 * on any clearance/reachability failure, then uses the canonical fallback and logs.
 */
export function generateRoomLayout(
  input: GenerateRoomLayoutInput,
  options: GenerateRoomLayoutOptions = {},
): RoomLayoutGenerationResult {
  if (
    typeof input.runSeed !== "string" ||
    input.runSeed.length === 0 ||
    input.runSeed.length > 64
  ) {
    throw new RangeError("runSeed must be a non-empty string of at most 64 characters");
  }
  if (typeof input.nodeId !== "string") throw new RangeError("nodeId must be a string");
  const depth = Math.floor(input.depth);
  const dims = roomDimensions(depth);
  if (dims === null || !Number.isInteger(input.depth)) {
    throw new RangeError(`unknown room depth ${input.depth}`);
  }
  if (!isValidKindDepth(input.kind, depth)) {
    throw new RangeError(`invalid room kind ${input.kind} for depth ${depth}`);
  }
  if (!Number.isFinite(input.playerCount) || input.playerCount < 1 || input.playerCount > 4) {
    throw new RangeError("playerCount must be between 1 and 4");
  }
  const playerCount = Math.floor(input.playerCount);
  const maxAttempts = options.maxAttempts ?? DEFAULT_ROOM_LAYOUT_ATTEMPTS;
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer");
  }
  const rngLayout = rngForStream(input.runSeed, "layout", input.nodeId, playerCount);
  const rngPuzzle = rngForStream(input.runSeed, "puzzle", input.nodeId, playerCount);
  let attempts = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    attempts += 1;
    const result = tryGenerateAttempt(
      rngLayout,
      rngPuzzle,
      { ...input, kind: input.kind, depth, playerCount },
      dims.halfW,
      dims.halfD,
    );
    if (result !== null) {
      const frozen = deepFreezeRoom(result);
      return {
        ...frozen,
        fallbackUsed: false,
        logs: [],
        attempts,
      };
    }
  }
  const fallback = getRoomFallback(input.kind, depth, playerCount);
  const frozenFallback = deepFreezeRoom(
    fallback.puzzle !== undefined
      ? { layout: fallback.layout, puzzle: fallback.puzzle }
      : { layout: fallback.layout },
  );
  const log: RoomLayoutLogEntry = {
    event: "room.layout_fallback",
    seed: input.runSeed,
    nodeId: input.nodeId,
    generator: "layout",
    failedConstraint: "layout_fallback",
  };
  options.onLog?.(log);
  return {
    ...frozenFallback,
    fallbackUsed: true,
    logs: [log],
    attempts,
  };
}
