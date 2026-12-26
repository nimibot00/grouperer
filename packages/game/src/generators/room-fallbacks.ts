import type { GlyphId } from "@grouperer/protocol";
import { GLYPH_IDS } from "@grouperer/protocol";
import { BRAZIER_RADIUS, HEARTH_RADIUS } from "../balance.js";
import { HEARTH_CONFIG } from "../content/hearth.js";
import {
  PILLAR_PILLAR_GAP,
  PILLAR_PORTAL_GAP,
  PILLAR_PROP_GAP,
  PILLAR_SPAWN_GAP,
  PILLAR_WALL_CLEARANCE,
  PORTAL_ALONG_FRACTION,
  PORTAL_BOUNDS_CLEARANCE,
  PORTAL_INSET,
  PORTAL_PROP_CLEARANCE,
  PORTAL_SPAWN_CLEARANCE,
} from "./room-clearances.js";
import type {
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
import { isPuzzleKind, ROOM_DEPTH_DIMENSIONS, roomDimensions } from "./roomTypes.js";

export const PLAYER_RADIUS = 0.55;
export const COLUMN_GRID_STEP = 0.25;

export interface FallbackRoom {
  readonly layout: LayoutSpec;
  readonly puzzle?: PuzzleSpec;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

export function makeSpawns(halfW: number, halfD: number): Vec2[] {
  const z = halfD - 2.2;
  const edge = halfW - 3;
  const xs = [-edge, -edge / 3, edge / 3, edge];
  return xs.map((x) => Object.freeze({ x, z }));
}

function makePortalCandidate(
  rng: { range(min: number, max: number): number },
  wall: "north" | "south" | "east" | "west",
  along: number,
  halfW: number,
  halfD: number,
): Vec2 {
  const innerX = halfW - PORTAL_INSET;
  const innerZ = halfD - PORTAL_INSET;
  const jitter = rng.range(-0.8, 0.8);
  switch (wall) {
    case "north":
      return { x: clamp(along + jitter, -innerX, innerX), z: -innerZ };
    case "south":
      return { x: clamp(along + jitter, -innerX, innerX), z: innerZ };
    case "east":
      return { x: innerX, z: clamp(along + jitter, -innerZ, innerZ) };
    default:
      return { x: -innerX, z: clamp(along + jitter, -innerZ, innerZ) };
  }
}

/**
 * 8 candidate portals (2 per wall at ±40% of the inner wall half-extent), each jittered
 * along the wall. Candidates failing clearance are dropped; callers require 6-8 valid.
 */
export function generatePortalCandidates(
  rng: { range(min: number, max: number): number },
  halfW: number,
  halfD: number,
  spawns: readonly Vec2[],
  solidProps: readonly StaticCircle[],
): Vec2[] {
  const innerX = halfW - PORTAL_INSET;
  const innerZ = halfD - PORTAL_INSET;
  const alongX = PORTAL_ALONG_FRACTION * innerX;
  const alongZ = PORTAL_ALONG_FRACTION * innerZ;
  const candidates: Vec2[] = [
    makePortalCandidate(rng, "north", -alongX, halfW, halfD),
    makePortalCandidate(rng, "north", alongX, halfW, halfD),
    makePortalCandidate(rng, "south", -alongX, halfW, halfD),
    makePortalCandidate(rng, "south", alongX, halfW, halfD),
    makePortalCandidate(rng, "east", -alongZ, halfW, halfD),
    makePortalCandidate(rng, "east", alongZ, halfW, halfD),
    makePortalCandidate(rng, "west", -alongZ, halfW, halfD),
    makePortalCandidate(rng, "west", alongZ, halfW, halfD),
  ];
  return candidates.filter((candidate) => portalValid(candidate, halfW, halfD, spawns, solidProps));
}

function portalValid(
  portal: Vec2,
  halfW: number,
  halfD: number,
  spawns: readonly Vec2[],
  solidProps: readonly StaticCircle[],
): boolean {
  if (Math.abs(portal.x) > halfW - PORTAL_BOUNDS_CLEARANCE) return false;
  if (Math.abs(portal.z) > halfD - PORTAL_BOUNDS_CLEARANCE) return false;
  for (const spawn of spawns) {
    if (dist(portal.x, portal.z, spawn.x, spawn.z) < PORTAL_SPAWN_CLEARANCE - 1e-9) return false;
  }
  for (const prop of solidProps) {
    if (dist(portal.x, portal.z, prop.x, prop.z) - prop.r < PORTAL_PROP_CLEARANCE - 1e-9) {
      return false;
    }
  }
  return true;
}

export function pillarPlacementOk(
  candidate: StaticCircle,
  halfW: number,
  halfD: number,
  pillars: readonly StaticCircle[],
  solidProps: readonly StaticCircle[],
  spawns: readonly Vec2[],
  portals: readonly Vec2[],
): boolean {
  const { x, z, r } = candidate;
  if (Math.abs(x) > halfW - r - PILLAR_WALL_CLEARANCE + 1e-9) return false;
  if (Math.abs(z) > halfD - r - PILLAR_WALL_CLEARANCE + 1e-9) return false;
  for (const prop of solidProps) {
    if (dist(x, z, prop.x, prop.z) - r - prop.r < PILLAR_PROP_GAP - 1e-9) return false;
  }
  for (const pillar of pillars) {
    if (dist(x, z, pillar.x, pillar.z) - r - pillar.r < PILLAR_PILLAR_GAP - 1e-9) return false;
  }
  for (const spawn of spawns) {
    if (dist(x, z, spawn.x, spawn.z) - r < PILLAR_SPAWN_GAP - 1e-9) return false;
  }
  for (const portal of portals) {
    if (dist(x, z, portal.x, portal.z) - r < PILLAR_PORTAL_GAP - 1e-9) return false;
  }
  return true;
}

export function propCircle(kind: "hearth" | "obelisk" | "brazier", anchor: Vec2): StaticCircle {
  const r =
    kind === "hearth"
      ? HEARTH_RADIUS
      : kind === "obelisk"
        ? HEARTH_CONFIG.obeliskRadius
        : BRAZIER_RADIUS;
  return { x: anchor.x, z: anchor.z, r, kind };
}

/** Fixed fallback portals (8 valid edge points, avoiding the spawn wall). */
function fallbackPortals(halfW: number, halfD: number): Vec2[] {
  const innerX = halfW - PORTAL_INSET;
  const innerZ = halfD - PORTAL_INSET;
  return [
    { x: -0.35 * halfW, z: -innerZ },
    { x: 0.35 * halfW, z: -innerZ },
    { x: innerX, z: -0.45 * halfD },
    { x: innerX, z: 0 },
    { x: innerX, z: 0.25 * halfD },
    { x: -innerX, z: -0.45 * halfD },
    { x: -innerX, z: 0 },
    { x: -innerX, z: 0.25 * halfD },
  ];
}

const FALLBACK_PILLARS: readonly StaticCircle[] = Object.freeze([
  Object.freeze({ x: -4.62, z: 0, r: 0.7, kind: "pillar" as const }),
  Object.freeze({ x: 4.62, z: 0, r: 0.7, kind: "pillar" as const }),
]);

const FALLBACK_RUNE_SLOTS: readonly Vec2[] = Object.freeze([
  Object.freeze({ x: -7, z: -1.5 }),
  Object.freeze({ x: -2.5, z: -3 }),
  Object.freeze({ x: 2.5, z: -3 }),
  Object.freeze({ x: 7, z: -1.5 }),
  Object.freeze({ x: 0, z: 2.8 }),
]);

const FALLBACK_SOCKET_SLOTS: readonly Vec2[] = Object.freeze([
  Object.freeze({ x: -6, z: -3.5 }),
  Object.freeze({ x: 6, z: -3.5 }),
  Object.freeze({ x: 0, z: 6 }),
]);

const GLYPH_ORDER: Readonly<Record<GlyphId, number>> = Object.freeze(
  Object.fromEntries(GLYPH_IDS.map((glyph, index) => [glyph, index])) as Record<GlyphId, number>,
);

function sortGlyphs(glyphs: readonly GlyphId[]): GlyphId[] {
  return [...glyphs].sort((a, b) => (GLYPH_ORDER[a] ?? 0) - (GLYPH_ORDER[b] ?? 0));
}

/** Build the canonical fallback puzzle for a puzzle room kind/depth/playerCount (C5 §3.6). */
export function buildFallbackPuzzle(
  kind: "puzzle_rune" | "puzzle_ember",
  _depth: number,
  playerCount: number,
): PuzzleSpec {
  const anchor = { x: 0, z: 0 };
  const players = clamp(Math.floor(playerCount), 1, 4);
  if (kind === "puzzle_rune") {
    const padCount = players >= 3 ? 5 : 4;
    const seqLength = players >= 3 ? 4 : 3;
    const glyphs = sortGlyphs(GLYPH_IDS.slice(0, padCount));
    const pads: RunePadSpec[] = glyphs.map((glyph, index) => ({
      x: FALLBACK_RUNE_SLOTS[index]?.x ?? 0,
      z: FALLBACK_RUNE_SLOTS[index]?.z ?? 0,
      glyph,
    }));
    const sequence = glyphs.slice(0, seqLength);
    const puzzle: RunePuzzleSpec = { kind: "rune", obelisk: anchor, pads, sequence };
    return puzzle;
  }
  const count = players >= 3 ? 3 : 2;
  const glyphs = sortGlyphs(GLYPH_IDS.slice(0, count));
  const sockets: EmberSocketSpec[] = glyphs.map((glyph, index) => ({
    id: index,
    x: FALLBACK_SOCKET_SLOTS[index]?.x ?? 0,
    z: FALLBACK_SOCKET_SLOTS[index]?.z ?? 0,
    glyph,
  }));
  const embers: EmberSpec[] = glyphs.map((glyph, index) => ({
    id: index,
    socketId: index,
    glyph,
  }));
  const puzzle: EmberPuzzleSpec = { kind: "ember", brazier: anchor, sockets, embers };
  return puzzle;
}

/**
 * Hand-authored canonical fallback layout per (room kind, depth, playerCount) (C5 §3.6).
 * Always valid for the shared layout/puzzle validators; used only after 50 failed attempts
 * or when invoked directly by tests/fault injection.
 */
export function getRoomFallback(
  kind: LayoutRoomKind,
  depth: number,
  playerCount: number,
): FallbackRoom {
  const dims = roomDimensions(depth) ?? ROOM_DEPTH_DIMENSIONS[1] ?? { halfW: 11, halfD: 8 };
  const halfW = dims.halfW;
  const halfD = dims.halfD;
  const spawns = makeSpawns(halfW, halfD);
  const portals = fallbackPortals(halfW, halfD);
  const props: StaticCircle[] = [];
  const layoutAnchor: Vec2 = { x: 0, z: 0 };
  if (kind === "defend") props.push(propCircle("hearth", layoutAnchor));
  if (kind === "puzzle_rune") props.push(propCircle("obelisk", layoutAnchor));
  if (kind === "puzzle_ember") props.push(propCircle("brazier", layoutAnchor));
  const staticCircles: StaticCircle[] = [...props, ...FALLBACK_PILLARS];
  const layout: LayoutSpec = {
    archetype: "open",
    halfW,
    halfD,
    staticCircles,
    playerSpawns: spawns,
    portals,
    ...(kind === "defend" ? { hearth: layoutAnchor } : {}),
    ...(kind === "elite" || kind === "boss" ? { bossSpawn: { x: 0, z: -(halfD - 3.2) } } : {}),
  };
  if (!isPuzzleKind(kind)) {
    return { layout };
  }
  return { layout, puzzle: buildFallbackPuzzle(kind, depth, playerCount) };
}

// Expose fallback puzzle slots for tests.
export const FALLBACK_PUZZLE_SLOTS = Object.freeze({
  runePads: FALLBACK_RUNE_SLOTS,
  emberSockets: FALLBACK_SOCKET_SLOTS,
});
