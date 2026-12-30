import { fastBalance } from "../content/fastBalance.js";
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
  const generatedEncounter = generateEncounterSpec({
    runSeed,
    nodeId: node.id,
    kind: encounterKind,
    depth: node.layer,
    playerCount,
    portalCount: layoutResult.layout.portals.length,
    ...(node.eliteKind !== undefined && node.type === "elite" ? { eliteKind: node.eliteKind } : {}),
    ...(node.type === "boss" ? { bossKind: "long_night" as const } : {}),
  });
  let encounter: EncounterSpec = generatedEncounter;
  let puzzle = layoutResult.puzzle;
  const fast = fastBalance();
  if (fast !== null) {
    if (encounter.kind === "attack") {
      encounter = {
        kind: "attack",
        waves: [
          {
            waveIndex: 0,
            batches: [
              {
                portal: 0,
                atTick: 0,
                enemies: {
                  gloomling: fast.attackEnemyCount,
                  skitter: 0,
                  spitter: 0,
                  bulwark: 0,
                },
              },
            ],
          },
        ],
      };
    } else if (encounter.kind === "defend") {
      encounter = {
        kind: "defend",
        durationTicks: fast.defendDurationTicks,
        batches: [
          {
            portal: 0,
            atTick: 0,
            focus: "hearth",
            enemies: {
              gloomling: fast.defendEnemyCount,
              skitter: 0,
              spitter: 0,
              bulwark: 0,
            },
          },
        ],
      };
    } else if (encounter.kind === "puzzle_harass") {
      encounter = {
        kind: "puzzle_harass",
        maxActive: Math.max(1, fast.harassEnemyCount),
        batches: Array.from({ length: fast.harassBatchCount }, (_, index) => ({
          portal: 0,
          atTick: index * fast.harassIntervalTicks,
          enemies: {
            gloomling: fast.harassEnemyCount,
            skitter: 0,
            spitter: 0,
            bulwark: 0,
          },
        })),
      };
    }
    if (puzzle?.kind === "rune") {
      puzzle = {
        ...puzzle,
        sequence: Object.freeze(puzzle.sequence.slice(0, fast.runeSequenceLength)),
      };
    }
  }
  return {
    nodeId: node.id,
    title: node.name,
    depth: node.layer,
    mapType: node.type,
    roomType: layoutKind,
    layout: layoutResult.layout,
    encounter,
    ...(puzzle !== undefined ? { puzzle } : {}),
  };
}
