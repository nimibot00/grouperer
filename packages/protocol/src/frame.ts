import { z } from "zod";
import { GLYPH_IDS, INPUT_LIMITS, MAX_PLAYERS } from "./constants.js";

/** Compact 20 Hz per-player frame tuples (C7 section 3). */
export const PlayerTupleSchema = z.tuple([
  z.number().int().min(0), // player id
  z.number(), // x
  z.number(), // z
  z.number(), // aimX
  z.number(), // aimZ
  z.number().int().min(0), // hp
  z.number().int().min(0), // maxHp
  z.number().int().min(0).max(2), // status: 0 up, 1 downed, 2 out
  z.number().int().min(0), // flags bitmask
  z.number().int().min(0), // dash cooldown ticks
  z.number().int().min(0), // revive progress ticks (current channel)
  z.number().int().min(0), // bleed-out ticks remaining
]);

export const EnemyTupleSchema = z.tuple([
  z.number().int().min(0), // actor id
  z.number().int().min(0), // kind code
  z.number(), // x
  z.number(), // z
  z.number(), // facingX
  z.number(), // facingZ
  z.number().int().min(0), // hp
  z.number().int().min(0), // maxHp
  z.number().int().min(0), // fsm state code
  z.number().int().min(0), // windup remaining ticks
  z.number().int().min(0), // flags bitmask
]);

export const ProjectileTupleSchema = z.tuple([
  z.number().int().min(0), // id
  z.number().int().min(0), // kind code
  z.number(), // x
  z.number(), // z
  z.number(), // vx
  z.number(), // vz
  z.number().int().min(0), // ttlTicks
]);

const GlyphIdSchema = z.enum(GLYPH_IDS);

export const AttackObjectiveSchema = z.strictObject({
  k: z.literal("attack"),
  wave: z.number().int().min(1),
  wavesTotal: z.number().int().min(1).max(3),
  alive: z.number().int().min(0),
  pending: z.number().int().min(0),
  nextWaveTicks: z.number().int().min(0).optional(),
});

export const DefendObjectiveSchema = z.strictObject({
  k: z.literal("defend"),
  timerTicks: z.number().int().min(0),
  hearth: z.tuple([z.number(), z.number(), z.number().int().min(0), z.number().int().min(0)]),
});

export const RunePadTupleSchema = z.tuple([
  z.number(), // x
  z.number(), // z
  GlyphIdSchema,
  z.number().int().min(0).max(1), // lit
  z.number().int().min(0), // occupancy ticks accumulated
]);

export const RuneObjectiveSchema = z.strictObject({
  k: z.literal("rune"),
  seq: z.array(GlyphIdSchema).min(1).max(5),
  activeIndex: z.number().int().min(0),
  pads: z.array(RunePadTupleSchema).min(1).max(5),
});

export const EmberSocketTupleSchema = z.tuple([
  z.number().int().min(0), // socket id
  z.number(), // x
  z.number(), // z
  GlyphIdSchema,
  z.number().int().min(0).max(1), // delivered
]);

export const EmberTupleSchema = z.tuple([
  z.number().int().min(0), // ember id
  z.number(), // x
  z.number(), // z
  z.number().int(), // carrierId (-1 = none)
  z.number().int().min(0), // socket id
  z.number().int().min(0), // pickup lock ticks
  z.number().int().min(0), // roll ticks remaining
]);

export const EmberObjectiveSchema = z.strictObject({
  k: z.literal("ember"),
  sockets: z.array(EmberSocketTupleSchema).min(1).max(3),
  embers: z.array(EmberTupleSchema).min(1).max(3),
});

export const EliteObjectiveSchema = z.strictObject({
  k: z.literal("elite"),
  eliteKind: z.enum(["bully", "roller"]),
});

export const BossObjectiveSchema = z.strictObject({
  k: z.literal("boss"),
  phase: z.number().int().min(1).max(3),
});

export const ObjectiveStateSchema = z.discriminatedUnion("k", [
  AttackObjectiveSchema,
  DefendObjectiveSchema,
  RuneObjectiveSchema,
  EmberObjectiveSchema,
  EliteObjectiveSchema,
  BossObjectiveSchema,
]);

export type ObjectiveState = z.infer<typeof ObjectiveStateSchema>;

export const GameFrameSchema = z.strictObject({
  e: z.number().int().min(0), // input epoch
  t: z.number().int().min(0), // server tick
  a: z.number().int().min(-1), // ack: last applied input seq for recipient (-1 = none)
  s: z.enum(["intro", "active", "cleared", "failed"]),
  o: ObjectiveStateSchema,
  p: z.array(PlayerTupleSchema).max(MAX_PLAYERS),
  n: z.array(EnemyTupleSchema).max(40),
  b: z.array(ProjectileTupleSchema).max(INPUT_LIMITS.maxEnemyProjectiles),
});

export type PlayerTuple = z.infer<typeof PlayerTupleSchema>;
export type EnemyTuple = z.infer<typeof EnemyTupleSchema>;
export type ProjectileTuple = z.infer<typeof ProjectileTupleSchema>;
export type GameFrame = z.infer<typeof GameFrameSchema>;
