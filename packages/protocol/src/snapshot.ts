import { z } from "zod";
import { IdSchema } from "./commands.js";
import { COLORS, MAX_PLAYERS, SYMBOLS } from "./constants.js";

export const ColorSchema = z.enum(COLORS);
export const SymbolSchema = z.enum(SYMBOLS);
export const RaritySchema = z.enum(["common", "rare", "cursed"]);

export const RoomPhaseSchema = z.enum(["lobby", "map", "room", "reward", "results"]);
export const RoomSubPhaseSchema = z.enum(["intro", "active", "cleared", "failed"]);
export const RoomTypeSchema = z.enum(["attack", "defend", "puzzle", "elite", "boss"]);
export const EliteKindSchema = z.enum(["bully", "roller"]);
export const ArchetypeSchema = z.enum(["open", "grove", "twin_lanes", "ring"]);
export const ObjectiveKindSchema = z.enum([
  "attack",
  "defend",
  "puzzle_rune",
  "puzzle_ember",
  "elite",
  "boss",
]);

export type RoomPhase = z.infer<typeof RoomPhaseSchema>;
export type RoomSubPhase = z.infer<typeof RoomSubPhaseSchema>;
export type RoomType = z.infer<typeof RoomTypeSchema>;
export type EliteKind = z.infer<typeof EliteKindSchema>;
export type Archetype = z.infer<typeof ArchetypeSchema>;

export const SeedSchema = z
  .string()
  .length(6)
  .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/);

export const VoteOptionSchema = z.strictObject({
  id: IdSchema,
  label: z.string().min(1).max(80),
  sublabel: z.string().max(120).optional(),
  icon: z.string().max(64).optional(),
  description: z.string().max(500).optional(),
  rarity: RaritySchema.optional(),
  tierBefore: z.number().int().min(0).max(3).optional(),
  tierAfter: z.number().int().min(1).max(3).optional(),
});

export const VoteViewSchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(["map", "reward"]),
  options: z.array(VoteOptionSchema).min(2).max(3),
  votes: z.record(z.string(), z.string()),
  yourVote: z.string().nullable(),
  deadlineMs: z.number().int().min(0),
  connectedCount: z.number().int().min(0).max(MAX_PLAYERS),
});

export const SingleOptionViewSchema = z.strictObject({
  nodeId: IdSchema,
  deadlineMs: z.number().int().min(0),
});

export const MapNodeViewSchema = z.strictObject({
  id: IdSchema,
  layer: z.number().int().min(1).max(6),
  type: RoomTypeSchema,
  name: z.string().min(1).max(80),
  x: z.number().min(0).max(1),
  eliteKind: EliteKindSchema.optional(),
});

export const MapViewSchema = z.strictObject({
  nodes: z.array(MapNodeViewSchema).min(2).max(30),
  edges: z.array(z.tuple([IdSchema, IdSchema])).max(80),
  reachable: z.array(IdSchema).max(3),
  current: IdSchema.nullable(),
});

export const Vec2Schema = z.strictObject({ x: z.number(), z: z.number() });

export const StaticCircleViewSchema = z.strictObject({
  x: z.number(),
  z: z.number(),
  r: z.number().positive(),
  kind: z.enum(["pillar", "hearth", "obelisk", "brazier"]),
});

export const RoomSceneSchema = z.strictObject({
  archetype: ArchetypeSchema,
  halfW: z.number().positive(),
  halfD: z.number().positive(),
  staticCircles: z.array(StaticCircleViewSchema).max(16),
  portals: z.array(Vec2Schema).min(1).max(12),
  playerSpawns: z.array(Vec2Schema).length(4),
  bossSpawn: Vec2Schema.optional(),
  objectiveKind: ObjectiveKindSchema,
});

export const RoomMetaSchema = z.strictObject({
  nodeId: IdSchema,
  type: RoomTypeSchema,
  title: z.string().min(1).max(80),
  roomPhase: RoomSubPhaseSchema,
  objectiveText: z.string().min(1).max(200),
  playerCount: z.number().int().min(1).max(MAX_PLAYERS),
});

export const BoonViewSchema = z.strictObject({
  id: IdSchema,
  tier: z.number().int().min(1).max(3),
});

export const RunViewSchema = z.strictObject({
  seed: SeedSchema,
  currentNodeId: IdSchema.nullable(),
  clearedNodeIds: z.array(IdSchema).max(6),
  boons: z.array(BoonViewSchema).max(14),
  roomsCleared: z.number().int().min(0).max(6),
  elapsedMs: z.number().int().min(0),
});

export const PlayerViewSchema = z.strictObject({
  id: IdSchema,
  name: z.string().min(1).max(40),
  color: ColorSchema,
  symbol: SymbolSchema,
  isHost: z.boolean(),
  connected: z.boolean(),
  hp: z.number().int().min(0).optional(),
  maxHp: z.number().int().positive().optional(),
  status: z.enum(["up", "down", "out"]).optional(),
});

export const TeamStatsSchema = z.strictObject({
  kills: z.number().int().min(0),
  revives: z.number().int().min(0),
  downs: z.number().int().min(0),
  shoveLaunches: z.number().int().min(0),
  pinballHits: z.number().int().min(0),
  friendlyBumps: z.number().int().min(0),
  wallBonks: z.number().int().min(0),
  hearthDamageTaken: z.number().int().min(0),
});

export const PlayerStatsSchema = z.strictObject({
  kills: z.number().int().min(0),
  damageDealt: z.number().int().min(0),
  revives: z.number().int().min(0),
  downs: z.number().int().min(0),
  pinballHits: z.number().int().min(0),
  friendlyBumps: z.number().int().min(0),
  wallBonks: z.number().int().min(0),
  stationaryDamageBlocked: z.number().int().min(0),
});

export const AwardSchema = z.strictObject({
  id: z.string().min(1).max(40),
  title: z.string().min(1).max(60),
  quip: z.string().min(1).max(160),
});

export const ResultsPlayerSchema = z.strictObject({
  playerId: IdSchema,
  name: z.string().min(1).max(40),
  color: ColorSchema,
  symbol: SymbolSchema,
  stats: PlayerStatsSchema,
  awards: z.array(AwardSchema).max(5),
});

export const ResultsViewSchema = z.strictObject({
  outcome: z.enum(["victory", "defeat"]),
  reason: z.enum(["boss_defeated", "wipe", "hearth_destroyed", "time_cap"]),
  durationMs: z.number().int().min(0),
  roomsCleared: z.number().int().min(0).max(6),
  seed: SeedSchema,
  boons: z.array(BoonViewSchema).max(14),
  team: TeamStatsSchema,
  players: z.array(ResultsPlayerSchema).max(MAX_PLAYERS),
});

export const NoticeSchema = z.strictObject({
  code: z.string().min(1).max(60),
  message: z.string().min(1).max(200),
});

export const RoomSnapshotSchema = z.strictObject({
  v: z.number().int().min(0),
  serverNow: z.number().int().min(0),
  phase: RoomPhaseSchema,
  room: z.strictObject({
    code: z.string().min(4).max(16),
    hostId: IdSchema,
    maxPlayers: z.literal(MAX_PLAYERS),
  }),
  you: z.strictObject({ playerId: IdSchema }),
  players: z.array(PlayerViewSchema).max(MAX_PLAYERS),
  run: RunViewSchema.optional(),
  map: MapViewSchema.optional(),
  roomMeta: RoomMetaSchema.optional(),
  roomScene: RoomSceneSchema.optional(),
  vote: VoteViewSchema.optional(),
  singleOption: SingleOptionViewSchema.optional(),
  results: ResultsViewSchema.optional(),
  notice: NoticeSchema.optional(),
});

export type VoteOption = z.infer<typeof VoteOptionSchema>;
export type VoteView = z.infer<typeof VoteViewSchema>;
export type RoomSnapshot = z.infer<typeof RoomSnapshotSchema>;
export type ResultsView = z.infer<typeof ResultsViewSchema>;
export type TeamStats = z.infer<typeof TeamStatsSchema>;
export type PlayerStats = z.infer<typeof PlayerStatsSchema>;
export type BoonView = z.infer<typeof BoonViewSchema>;
export type MapNodeView = z.infer<typeof MapNodeViewSchema>;
export type MapView = z.infer<typeof MapViewSchema>;
export type Notice = z.infer<typeof NoticeSchema>;
export type RoomMeta = z.infer<typeof RoomMetaSchema>;
export type RoomScene = z.infer<typeof RoomSceneSchema>;

export function createEmptyTeamStats(): TeamStats {
  return {
    kills: 0,
    revives: 0,
    downs: 0,
    shoveLaunches: 0,
    pinballHits: 0,
    friendlyBumps: 0,
    wallBonks: 0,
    hearthDamageTaken: 0,
  };
}

export function createEmptyPlayerStats(): PlayerStats {
  return {
    kills: 0,
    damageDealt: 0,
    revives: 0,
    downs: 0,
    pinballHits: 0,
    friendlyBumps: 0,
    wallBonks: 0,
    stationaryDamageBlocked: 0,
  };
}
