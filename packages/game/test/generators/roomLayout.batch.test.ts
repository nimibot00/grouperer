import { describe, expect, it } from "vitest";
import type { LayoutRoomKind } from "../../src/index.js";
import { generateRoomLayout, validateRoomLayout } from "../../src/index.js";

const SEED_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function makeSeed(index: number): string {
  let value = index;
  let seed = "";
  for (let i = 0; i < 6; i += 1) {
    seed = `${SEED_ALPHABET[value % SEED_ALPHABET.length] ?? "A"}${seed}`;
    value = Math.floor(value / SEED_ALPHABET.length);
  }
  return seed;
}

const BATCH_SEEDS = 50;
const PLAYER_COUNTS = [1, 2, 4] as const;

describe("room layout generator batch", () => {
  it("50 seeds × every kind/depth/player-count combination with zero fallbacks and zero errors", () => {
    const combos: { kind: LayoutRoomKind; depth: number; playerCount: number }[] = [];
    for (const kind of ["attack", "defend", "puzzle_rune", "puzzle_ember"] as const) {
      for (const depth of [1, 2, 3, 4]) {
        for (const playerCount of PLAYER_COUNTS) combos.push({ kind, depth, playerCount });
      }
    }
    for (const kind of ["elite", "boss"] as const) {
      for (const playerCount of PLAYER_COUNTS) {
        combos.push({ kind, depth: kind === "elite" ? 5 : 6, playerCount });
      }
    }

    const archetypeHistogram: Record<string, number> = {};
    const layoutHistogram: Record<string, number> = {};
    let total = 0;
    let fallbacks = 0;

    for (const combo of combos) {
      for (let i = 0; i < BATCH_SEEDS; i += 1) {
        const seed = makeSeed(5000 + i * 13 + combo.depth * 7 + combo.playerCount);
        const nodeId = `n${combo.depth}-${i % 3}`;
        const result = generateRoomLayout({
          runSeed: seed,
          nodeId,
          kind: combo.kind,
          depth: combo.depth,
          playerCount: combo.playerCount,
        });
        total += 1;
        if (result.fallbackUsed) {
          fallbacks += 1;
          continue;
        }
        const errors = validateRoomLayout(result.layout, result.puzzle, combo);
        expect(errors, `${combo.kind} d${combo.depth} p${combo.playerCount} seed ${seed}`).toEqual(
          [],
        );
        archetypeHistogram[result.layout.archetype] =
          (archetypeHistogram[result.layout.archetype] ?? 0) + 1;
        const key = `${combo.kind}:d${combo.depth}:p${combo.playerCount}`;
        layoutHistogram[key] = (layoutHistogram[key] ?? 0) + 1;
      }
    }

    expect(fallbacks).toBe(0);
    expect(total).toBe(combos.length * BATCH_SEEDS);
    expect(Object.keys(layoutHistogram)).toHaveLength(combos.length);
    expect(archetypeHistogram.ring ?? 0).toBeGreaterThan(0);
    console.info(
      "room layout batch",
      `total=${total}`,
      "fallbacks=0",
      "archetypes",
      JSON.stringify(Object.fromEntries(Object.entries(archetypeHistogram).sort())),
    );
  }, 120000);
});
