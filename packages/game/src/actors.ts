export type ActorKind =
  | "player"
  | "gloomling"
  | "skitter"
  | "spitter"
  | "bulwark"
  | "big_bully"
  | "big_roller"
  | "long_night";

export type ActorFaction = "player" | "enemy";

/** `up` = standing/alive; players may be downed/out; enemies become dead. */
export type ActorStatus = "up" | "downed" | "out" | "dead";

export const ENEMY_KINDS = [
  "gloomling",
  "skitter",
  "spitter",
  "bulwark",
  "big_bully",
  "big_roller",
  "long_night",
] as const satisfies readonly ActorKind[];

/** Launchable normal enemies per C1. */
export const LAUNCHABLE_KINDS = [
  "gloomling",
  "skitter",
  "spitter",
] as const satisfies readonly ActorKind[];

/** Heavy actors that cannot be displaced or launched by dash-shove. */
export const SHOVE_IMMOVABLE_KINDS = [
  "big_bully",
  "long_night",
] as const satisfies readonly ActorKind[];

export interface CombatActor {
  readonly id: number;
  readonly kind: ActorKind;
  readonly faction: ActorFaction;
  /** Optional incoming-damage multiplier (Big Bully stunned: 1.5). */
  readonly damageTakenMult?: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Base collision mass; players already include Big Boots modifiers here. */
  readonly baseMass: number;
  /** Knockback velocity (u/s); decays each tick. */
  readonly kbX: number;
  readonly kbZ: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: ActorStatus;
  /** Invulnerability frames remaining (ticks); dashed i-frames and revive/hit i-frames both use this. */
  readonly invulnerableTicks: number;
  /** Consecutive qualifying stationary ticks for players (0 when not braced). */
  readonly braceTicks: number;
  readonly solid: boolean;
  readonly facingX: number;
  readonly facingZ: number;
  /** Last player id that launched this enemy (null when not launched). */
  readonly launchedBy: number | null;
  readonly launchHits: number;
  /** >0 while this enemy is in launched state. */
  readonly launchTicksRemaining: number;
  /** Enemy ids already damaged by the current launch. */
  readonly launchVictims: readonly number[];
}

export interface CreateActorOptions {
  readonly id: number;
  readonly kind: ActorKind;
  readonly x: number;
  readonly z: number;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly baseMass?: number;
  readonly facingX?: number;
  readonly facingZ?: number;
  readonly status?: ActorStatus;
  readonly braceTicks?: number;
  readonly damageTakenMult?: number;
  readonly invulnerableTicks?: number;
  readonly kbX?: number;
  readonly kbZ?: number;
  readonly launchedBy?: number | null;
  readonly launchHits?: number;
  readonly launchTicksRemaining?: number;
  readonly launchVictims?: readonly number[];
}

import { ACTOR_STATS } from "./balance.js";

export function isPlayerKind(kind: ActorKind): boolean {
  return kind === "player";
}

export function createCombatActor(options: CreateActorOptions): CombatActor {
  const stats = ACTOR_STATS[options.kind];
  const status = options.status ?? "up";
  const maxHp = options.maxHp ?? stats.maxHp;
  const hp = options.hp ?? maxHp;
  const faction: ActorFaction = options.kind === "player" ? "player" : "enemy";
  return {
    id: options.id,
    kind: options.kind,
    faction,
    x: options.x,
    z: options.z,
    radius: stats.radius,
    baseMass: options.baseMass ?? stats.baseMass,
    kbX: options.kbX ?? 0,
    kbZ: options.kbZ ?? 0,
    hp,
    maxHp,
    status,
    invulnerableTicks: options.invulnerableTicks ?? 0,
    braceTicks: options.braceTicks ?? 0,
    solid: status !== "out" && status !== "dead",
    facingX: options.facingX ?? 0,
    facingZ: options.facingZ ?? -1,
    ...(options.damageTakenMult !== undefined ? { damageTakenMult: options.damageTakenMult } : {}),
    launchedBy: options.launchedBy ?? null,
    launchHits: options.launchHits ?? 0,
    launchTicksRemaining: options.launchTicksRemaining ?? 0,
    launchVictims: options.launchVictims ?? [],
  };
}

export function withActor(actor: CombatActor, patch: Partial<CombatActor>): CombatActor {
  return { ...actor, ...patch };
}

export function sortActorsById(actors: readonly CombatActor[]): CombatActor[] {
  return [...actors].sort((a, b) => a.id - b.id);
}
