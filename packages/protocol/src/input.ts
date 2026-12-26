import { z } from "zod";
import { INPUT_LIMITS } from "./constants.js";

/**
 * Client -> server input intent for one 20 Hz tick (C2 section 1).
 * `moveY`/`aimY` are ground-plane Z components; `aimX/aimY` are a direction, not a target.
 */
export interface InputFrame {
  seq: number;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  fire: boolean;
  dash: boolean;
  interact: boolean;
  viewTick: number;
}

export const INPUT_FRAME_KEYS = [
  "seq",
  "moveX",
  "moveY",
  "aimX",
  "aimY",
  "fire",
  "dash",
  "interact",
  "viewTick",
] as const satisfies readonly (keyof InputFrame)[];

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

export const InputFrameSchema: z.ZodType<InputFrame> = z.strictObject({
  seq: z.number().int().min(0).max(MAX_SAFE),
  moveX: z.number().min(-1).max(1),
  moveY: z.number().min(-1).max(1),
  aimX: z.number().min(-1).max(1),
  aimY: z.number().min(-1).max(1),
  fire: z.boolean(),
  dash: z.boolean(),
  interact: z.boolean(),
  viewTick: z.number().int().min(0).max(MAX_SAFE),
});

export function isQueuedSeq(seq: number, lastReceived: number): boolean {
  return seq > lastReceived && seq <= lastReceived + INPUT_LIMITS.maxSeqLead;
}

/**
 * Hot-path guard for the 20 Hz input stream. Must accept/reject exactly the same
 * plain JSON values as InputFrameSchema (verified by fuzz equivalence tests).
 */
export function parseInputFrameHot(value: unknown): InputFrame | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== INPUT_FRAME_KEYS.length) return null;
  const record = value as Record<string, unknown>;

  const seq = record.seq;
  const moveX = record.moveX;
  const moveY = record.moveY;
  const aimX = record.aimX;
  const aimY = record.aimY;
  const fire = record.fire;
  const dash = record.dash;
  const interact = record.interact;
  const viewTick = record.viewTick;

  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return null;
  if (typeof viewTick !== "number" || !Number.isSafeInteger(viewTick) || viewTick < 0) return null;
  if (!isAxis(moveX) || !isAxis(moveY) || !isAxis(aimX) || !isAxis(aimY)) return null;
  if (typeof fire !== "boolean" || typeof dash !== "boolean" || typeof interact !== "boolean") {
    return null;
  }
  for (const key of INPUT_FRAME_KEYS) {
    if (!Object.hasOwn(record, key)) return null;
  }
  return { seq, moveX, moveY, aimX, aimY, fire, dash, interact, viewTick };
}

function isAxis(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -1 && value <= 1;
}

export function parseInputFrame(value: unknown): InputFrame | null {
  const parsed = InputFrameSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
