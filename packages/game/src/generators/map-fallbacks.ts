import type { RoomType } from "./map.js";

/** Canonical fallback type tables for layers 1-4, keyed by `${w1}-${w2}-${w3}` (C5 §2.3). */
function table(rows: readonly (readonly RoomType[])[]): readonly (readonly RoomType[])[] {
  return Object.freeze(rows.map((row) => Object.freeze([...row])));
}

export const MAP_TYPE_FALLBACKS: Readonly<Record<string, readonly (readonly RoomType[])[]>> =
  Object.freeze({
    "2-2-2": table([
      ["puzzle", "attack"],
      ["puzzle", "puzzle"],
      ["defend", "defend"],
      ["attack", "attack"],
    ]),
    "2-2-3": table([
      ["puzzle", "attack"],
      ["puzzle", "puzzle"],
      ["defend", "defend", "defend"],
      ["attack", "attack"],
    ]),
    "2-3-2": table([
      ["puzzle", "attack"],
      ["puzzle", "puzzle", "puzzle"],
      ["defend", "defend"],
      ["attack", "attack"],
    ]),
    "2-3-3": table([
      ["puzzle", "attack"],
      ["puzzle", "puzzle", "puzzle"],
      ["defend", "defend", "defend"],
      ["attack", "attack"],
    ]),
    "3-2-2": table([
      ["puzzle", "puzzle", "attack"],
      ["puzzle", "puzzle"],
      ["defend", "defend"],
      ["attack", "attack"],
    ]),
    "3-2-3": table([
      ["puzzle", "puzzle", "attack"],
      ["puzzle", "puzzle"],
      ["defend", "defend", "defend"],
      ["attack", "attack"],
    ]),
    "3-3-2": table([
      ["puzzle", "puzzle", "attack"],
      ["puzzle", "puzzle", "puzzle"],
      ["defend", "defend"],
      ["attack", "attack"],
    ]),
    "3-3-3": table([
      ["puzzle", "puzzle", "attack"],
      ["puzzle", "puzzle", "puzzle"],
      ["defend", "defend", "defend"],
      ["attack", "attack"],
    ]),
  });

export const FALLBACK_WIDTH_KEYS: readonly string[] = Object.freeze([
  "2-2-2",
  "2-2-3",
  "2-3-2",
  "2-3-3",
  "3-2-2",
  "3-2-3",
  "3-3-2",
  "3-3-3",
]);
