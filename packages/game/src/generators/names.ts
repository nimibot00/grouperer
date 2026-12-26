import type { Rng } from "../rng.js";

export const NAME_MAX_LENGTH = 28;
export const NAME_ATTEMPTS_PER_NODE = 50;

const ADJECTIVES = [
  "Glimmering",
  "Crooked",
  "Quiet",
  "Restless",
  "Golden",
  "Hollow",
  "Mossy",
  "Wandering",
  "Amber",
  "Drowsy",
  "Bristling",
  "Velvet",
  "Starlit",
  "Rustling",
  "Tangled",
  "Sunken",
  "Bright",
  "Stubborn",
  "Frosted",
  "Humble",
  "Lucky",
  "Lonely",
  "Humming",
  "Silver",
  "Twilight",
  "Brittle",
  "Curious",
  "Flickering",
  "Sturdy",
  "Whispering",
] as const;

const NOUNS = [
  "Lantern",
  "Hollow",
  "Grove",
  "Candle",
  "Kettle",
  "Compass",
  "Pillar",
  "Moth",
  "Ember",
  "Threshold",
  "Orchard",
  "Bramble",
  "Acorn",
  "Bridge",
  "Cellar",
  "Chimney",
  "Creek",
  "Crown",
  "Ferry",
  "Gable",
  "Harbor",
  "Hearth",
  "Hill",
  "Junction",
  "Kiln",
  "Ladder",
  "Meadow",
  "Mill",
  "Nook",
  "Orchid",
  "Pantry",
  "Pebble",
  "Porch",
  "Quarry",
  "Ridge",
  "Shrine",
  "Stump",
  "Trellis",
  "Valley",
  "Willow",
] as const;

const PLURAL_NOUNS = [
  "Lanterns",
  "Gloomlings",
  "Skitters",
  "Brambles",
  "Candles",
  "Pebbles",
  "Shadows",
  "Echoes",
  "Whispers",
  "Pillars",
  "Sparks",
  "Barrels",
  "Jars",
  "Bells",
  "Kettles",
  "Hills",
  "Moths",
  "Roots",
  "Stones",
  "Twigs",
] as const;

const NUMBER_WORDS = [
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
] as const;

export const RESERVED_MAP_NAMES: readonly string[] = Object.freeze([
  "The Big Bully",
  "The Big Roller",
  "The Long Night",
]);

/** Normalize arbitrary text into a plain ASCII room name (letters, spaces, apostrophes, hyphens). */
export function sanitizeRoomName(raw: string): string {
  return raw
    .replace(/[^A-Za-z' -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[' -]+|[' -]+$/g, "");
}

function toRoman(value: number): string {
  const numerals: readonly [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let remaining = value;
  let out = "";
  for (const [n, symbol] of numerals) {
    while (remaining >= n) {
      out += symbol;
      remaining -= n;
    }
  }
  return out;
}

function buildCandidate(rng: Rng): string {
  const template = rng.int(5);
  const adj = (): string => rng.pick(ADJECTIVES);
  const noun = (): string => rng.pick(NOUNS);
  switch (template) {
    case 0:
      return `The ${adj()} ${noun()}`;
    case 1:
      return `The ${noun()} of ${noun()}`;
    case 2:
      return `${rng.pick(NUMBER_WORDS)} ${rng.pick(PLURAL_NOUNS)} and a ${noun()}`;
    case 3:
      return `A Very ${adj()} ${noun()}`;
    default:
      return `The ${adj()} ${noun()} Affair`;
  }
}

export interface RoomNameGenerator {
  /** Draw the next unique valid normal room name. */
  next(): string;
}

/**
 * Deterministic room-name generator backed by the `names` stream (C5 §2.4).
 * Rejects names longer than 28 chars or already used; after 50 candidates per node,
 * appends a roman numeral to a short base name.
 */
export function createRoomNameGenerator(
  rng: Rng,
  reservedNames: readonly string[] = RESERVED_MAP_NAMES,
): RoomNameGenerator {
  const used = new Set<string>(reservedNames);
  let fallbackCounter = 2;
  const isValidCandidate = (name: string): boolean =>
    name.length > 0 && name.length <= NAME_MAX_LENGTH && !used.has(name);

  return {
    next(): string {
      for (let attempt = 0; attempt < NAME_ATTEMPTS_PER_NODE; attempt += 1) {
        const candidate = sanitizeRoomName(buildCandidate(rng));
        if (isValidCandidate(candidate)) {
          used.add(candidate);
          return candidate;
        }
      }
      // Exhausted candidates: append a roman numeral (II, III, ...) to a short base name.
      for (let guard = 0; guard < 1000; guard += 1) {
        const suffix = ` ${toRoman(fallbackCounter)}`;
        fallbackCounter += 1;
        const baseCandidate = sanitizeRoomName(buildCandidate(rng));
        const base = (baseCandidate.length > 0 ? baseCandidate : "Room").slice(
          0,
          Math.max(1, NAME_MAX_LENGTH - suffix.length),
        );
        const candidate = `${base}${suffix}`;
        if (isValidCandidate(candidate)) {
          used.add(candidate);
          return candidate;
        }
      }
      throw new Error("room name generator exhausted");
    },
  };
}
