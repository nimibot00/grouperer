import { z } from "zod";
import { EVENT_CODES, INPUT_LIMITS } from "./constants.js";

export const EventCodeSchema = z.enum(EVENT_CODES);
export type EventCode = z.infer<typeof EventCodeSchema>;

/** A reliable gameplay event tuple: [eventCode, ...args]. Args are code-specific (C6 section 6). */
export const GameEventTupleSchema = z.tuple([EventCodeSchema], z.unknown());

export const GameEventsSchema = z.strictObject({
  e: z.number().int().min(0),
  t: z.number().int().min(0),
  ev: z.array(GameEventTupleSchema).max(INPUT_LIMITS.maxEventBatch),
});

export type GameEventTuple = z.infer<typeof GameEventTupleSchema>;
export type GameEvents = z.infer<typeof GameEventsSchema>;
