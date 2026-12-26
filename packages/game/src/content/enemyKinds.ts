import type { ActorKind } from "../actors.js";

/** Enemy kinds that appear in generated encounter packs (normal enemies). */
export type EnemyKindForContent = Extract<
  ActorKind,
  "gloomling" | "skitter" | "spitter" | "bulwark"
>;
