import { type GameEvents, GameEventsSchema } from "./events.js";
import { type GameFrame, GameFrameSchema } from "./frame.js";
import { type RoomSnapshot, RoomSnapshotSchema } from "./snapshot.js";

/** Decode/encode compact gameplay frames (JSON tuple arrays per C7 §3). */
export function encodeFrame(frame: GameFrame): string {
  return JSON.stringify(GameFrameSchema.parse(frame));
}

export function decodeFrame(raw: string): GameFrame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SyntaxError("invalid game frame JSON");
  }
  const result = GameFrameSchema.safeParse(parsed);
  if (!result.success) throw result.error;
  return result.data;
}

/** Encode/decode reliable gameplay event batches (C7 §3; ≤128 ordered tuples). */
export function encodeEvents(batch: GameEvents): string {
  return JSON.stringify(GameEventsSchema.parse(batch));
}

export function decodeEvents(raw: string): GameEvents {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SyntaxError("invalid game events JSON");
  }
  const result = GameEventsSchema.safeParse(parsed);
  if (!result.success) throw result.error;
  return result.data;
}

export function encodeSnapshot(snapshot: RoomSnapshot): string {
  return JSON.stringify(RoomSnapshotSchema.parse(snapshot));
}

export function decodeSnapshot(raw: string): RoomSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new SyntaxError("invalid room snapshot JSON");
  }
  const result = RoomSnapshotSchema.safeParse(parsed);
  if (!result.success) throw result.error;
  return result.data;
}

/**
 * Stale snapshot handling (C7 §3-5): clients track the highest applied snapshot version and
 * ignore any snapshot whose `v` is not strictly greater than the applied version.
 */
export function shouldApplySnapshot(
  currentVersion: number | null,
  incomingVersion: number,
): boolean {
  if (!Number.isFinite(incomingVersion)) return false;
  return currentVersion === null || incomingVersion > currentVersion;
}

export function isStaleSnapshot(currentVersion: number | null, incomingVersion: number): boolean {
  return !shouldApplySnapshot(currentVersion, incomingVersion);
}
