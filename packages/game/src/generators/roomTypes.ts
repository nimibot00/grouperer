import type { GlyphId } from "@grouperer/protocol";

export type LayoutRoomKind =
  "attack" | "defend" | "puzzle_rune" | "puzzle_ember" | "elite" | "boss";

export type Archetype = "open" | "grove" | "twin_lanes" | "ring";

export type StaticCircleKind = "pillar" | "hearth" | "obelisk" | "brazier";

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface StaticCircle {
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly kind: StaticCircleKind;
}

export interface LayoutSpec {
  readonly archetype: Archetype;
  readonly halfW: number;
  readonly halfD: number;
  readonly staticCircles: readonly StaticCircle[];
  readonly playerSpawns: readonly Vec2[];
  readonly portals: readonly Vec2[];
  readonly hearth?: Vec2;
  readonly bossSpawn?: Vec2;
}

export interface RunePadSpec {
  readonly x: number;
  readonly z: number;
  readonly glyph: GlyphId;
}

export interface RunePuzzleSpec {
  readonly kind: "rune";
  readonly obelisk: Vec2;
  readonly pads: readonly RunePadSpec[];
  readonly sequence: readonly GlyphId[];
}

export interface EmberSocketSpec {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly glyph: GlyphId;
}

export interface EmberSpec {
  readonly id: number;
  readonly socketId: number;
  readonly glyph: GlyphId;
}

export interface EmberPuzzleSpec {
  readonly kind: "ember";
  readonly brazier: Vec2;
  readonly sockets: readonly EmberSocketSpec[];
  readonly embers: readonly EmberSpec[];
}

export type PuzzleSpec = RunePuzzleSpec | EmberPuzzleSpec;

export interface RoomDimensions {
  readonly halfW: number;
  readonly halfD: number;
}

/** C5 §3.1 room dimensions by depth (1-4 normal, 5 elite, 6 boss). */
export const ROOM_DEPTH_DIMENSIONS: Readonly<Record<number, RoomDimensions>> = Object.freeze({
  1: Object.freeze({ halfW: 11, halfD: 8 }),
  2: Object.freeze({ halfW: 12, halfD: 8.5 }),
  3: Object.freeze({ halfW: 13, halfD: 9.5 }),
  4: Object.freeze({ halfW: 14, halfD: 10 }),
  5: Object.freeze({ halfW: 14, halfD: 10.5 }),
  6: Object.freeze({ halfW: 15, halfD: 11 }),
});

export function roomDimensions(depth: number): RoomDimensions | null {
  return ROOM_DEPTH_DIMENSIONS[depth] ?? null;
}

export function isValidKindDepth(kind: LayoutRoomKind, depth: number): boolean {
  if (kind === "elite") return depth === 5;
  if (kind === "boss") return depth === 6;
  return depth >= 1 && depth <= 4;
}

export function isPuzzleKind(kind: LayoutRoomKind): kind is "puzzle_rune" | "puzzle_ember" {
  return kind === "puzzle_rune" || kind === "puzzle_ember";
}
