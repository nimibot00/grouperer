import type { EncounterSpec } from "../generators/encounter.js";
import { generateEncounterSpec } from "../generators/encounter.js";
import type { MapNode, RoomType } from "../generators/map.js";
import { generateRoomLayout } from "../generators/roomLayout.js";
import type { LayoutSpec, PuzzleSpec } from "../generators/roomTypes.js";
import { rngForStream } from "../rng.js";
import type { RoomScriptType } from "../room/types.js";

export interface GeneratedRunRoom {
  readonly nodeId: string;
  readonly title: string;
  readonly depth: number;
  readonly mapType: RoomType;
  readonly roomType: RoomScriptType;
  readonly layout: LayoutSpec;
  readonly encounter: EncounterSpec;
  readonly puzzle?: PuzzleSpec;
}

function puzzleLayoutKind(
  runSeed: string,
  nodeId: string,
  playerCount: number,
): "puzzle_rune" | "puzzle_ember" {
  // Puzzle variant has no dedicated stream in C5; pick deterministically from the puzzle stream.
  const rng = rngForStream(runSeed, "puzzle", nodeId, playerCount);
  return rng.int(2) === 0 ? "puzzle_rune" : "puzzle_ember";
}

/**
 * Build the deterministic RoomSpec contents for a map node from `(runSeed, nodeId, playerCount)`
 * (C5). Layout/puzzle and encounters come from their independent generator streams.
 */
export function generateRunRoomSpec(
  runSeed: string,
  node: MapNode,
  playerCount: number,
): GeneratedRunRoom {
  let layoutKind: "attack" | "defend" | "puzzle_rune" | "puzzle_ember" | "elite" | "boss";
  let encounterKind: "attack" | "defend" | "puzzle_harass" | "elite" | "boss";
  if (node.type === "attack") {
    layoutKind = "attack";
    encounterKind = "attack";
  } else if (node.type === "defend") {
    layoutKind = "defend";
    encounterKind = "defend";
  } else if (node.type === "puzzle") {
    layoutKind = puzzleLayoutKind(runSeed, node.id, playerCount);
    encounterKind = "puzzle_harass";
  } else if (node.type === "elite") {
    layoutKind = "elite";
    encounterKind = "elite";
  } else {
    layoutKind = "boss";
    encounterKind = "boss";
  }
  const layoutResult = generateRoomLayout({
    runSeed,
    nodeId: node.id,
    kind: layoutKind,
    depth: node.layer,
    playerCount,
  });
  const encounter = generateEncounterSpec({
    runSeed,
    nodeId: node.id,
    kind: encounterKind,
    depth: node.layer,
    playerCount,
    portalCount: layoutResult.layout.portals.length,
    ...(node.eliteKind !== undefined && node.type === "elite" ? { eliteKind: node.eliteKind } : {}),
    ...(node.type === "boss" ? { bossKind: "long_night" as const } : {}),
  });
  return {
    nodeId: node.id,
    title: node.name,
    depth: node.layer,
    mapType: node.type,
    roomType: layoutKind,
    layout: layoutResult.layout,
    encounter,
    ...(layoutResult.puzzle !== undefined ? { puzzle: layoutResult.puzzle } : {}),
  };
}
