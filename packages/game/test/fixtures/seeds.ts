/**
 * Named regression seeds (C8 §2, generators §6). Seeds are 6 characters from the
 * server seed alphabet; display format is `GRP-XXXXXX`.
 */
export const SEED_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const SEED_LENGTH = 6;

export interface NamedSeed {
  readonly name: string;
  /** 6-character run seed (no GRP- prefix). */
  readonly seed: string;
  readonly playerCount: 1 | 2 | 3 | 4;
  readonly notes: string;
}

export const NAMED_SEEDS: readonly NamedSeed[] = Object.freeze([
  {
    name: "typical",
    seed: "K7M2QX",
    playerCount: 2,
    notes: "Typical two-player run for general determinism checks.",
  },
  {
    name: "fourPlayerBoss",
    seed: "R9W4TC",
    playerCount: 4,
    notes: "Four-player depth-4 route to the final boss.",
  },
  {
    name: "fourPlayerEdge",
    seed: "M3PX8Z",
    playerCount: 4,
    notes: "Four-player edge-layout / layout stress seed.",
  },
  {
    name: "soloEdge",
    seed: "H5N8VB",
    playerCount: 1,
    notes: "Solo run edge-case seed (smaller budgets, 2-ember puzzles).",
  },
  {
    name: "e2eFast",
    seed: "E2E2FA",
    playerCount: 2,
    notes: "Fast-balance profile seed for end-to-end tests (valid alphabet only).",
  },
]);

export function namedSeed(name: string): NamedSeed {
  const found = NAMED_SEEDS.find((entry) => entry.name === name);
  if (!found) throw new Error(`unknown named seed: ${name}`);
  return found;
}

export function formatSeed(seed: string): string {
  return `GRP-${seed}`;
}
