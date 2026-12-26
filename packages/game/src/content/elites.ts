import type { ActorKind } from "../actors.js";
import { ACTOR_STATS } from "../balance.js";

export type EliteKind = "bully" | "roller";

/** Elite and boss HP scale by connected player count (C6 §3/§4). */
export const PLAYER_COUNT_HP_MULT: readonly number[] = Object.freeze([1.0, 1.4, 1.75, 2.0]);
export const ENEMY_SCALE_PLAYER_COUNTS = 4;

/** Scale base HP by player count (1-4), rounding half up. */
export function scaleBossHp(baseHp: number, playerCount: number): number {
  const safeCount = Math.max(1, Math.min(ENEMY_SCALE_PLAYER_COUNTS, Math.floor(playerCount)));
  const mult = PLAYER_COUNT_HP_MULT[safeCount - 1] ?? 1;
  return Math.floor(baseHp * mult + 0.5);
}

export interface BigBullyConfig {
  readonly kind: EliteKind;
  readonly actorKind: ActorKind;
  readonly baseHp: number;
  readonly radius: number;
  readonly mass: number;
  readonly speed: number;
  readonly slamRange: number;
  readonly slamWindupTicks: number;
  readonly slamDamage: number;
  readonly slamKnockback: number;
  readonly slamRecoverTicks: number;
  readonly slamCooldownTicks: number;
  readonly chargeMinRange: number;
  readonly chargeMaxRange: number;
  readonly chargeMaxDistance: number;
  readonly chargeWidth: number;
  readonly chargeWindupTicks: number;
  readonly chargeSpeed: number;
  readonly chargeDamage: number;
  readonly chargeKnockback: number;
  readonly chargeStunTicks: number;
  readonly chargeStunnedDamageMult: number;
  readonly chargeRecoverTicks: number;
  readonly chargeCooldownTicks: number;
  readonly touchDamage: number;
  readonly touchCooldownTicks: number;
}

/** The Big Bully — C6 §3. */
export const BIG_BULLY_CONFIG: Readonly<BigBullyConfig> = Object.freeze({
  kind: "bully",
  actorKind: "big_bully",
  baseHp: 520,
  radius: ACTOR_STATS.big_bully.radius,
  mass: ACTOR_STATS.big_bully.baseMass,
  speed: 1.4,
  slamRange: 3.2,
  slamWindupTicks: 16,
  slamDamage: 18,
  slamKnockback: 6,
  slamRecoverTicks: 20,
  slamCooldownTicks: 60, // 3.0 s
  chargeMinRange: 5,
  chargeMaxRange: 12,
  chargeMaxDistance: 14,
  chargeWidth: 2.2,
  chargeWindupTicks: 18,
  chargeSpeed: 15,
  chargeDamage: 22,
  chargeKnockback: 10,
  chargeStunTicks: 24,
  chargeStunnedDamageMult: 1.5,
  chargeRecoverTicks: 16,
  chargeCooldownTicks: 80, // 4.0 s
  touchDamage: 10,
  touchCooldownTicks: 16, // 0.8 s
});

export interface BigRollerConfig {
  readonly kind: EliteKind;
  readonly actorKind: ActorKind;
  readonly baseHp: number;
  readonly radius: number;
  readonly mass: number;
  readonly speed: number;
  readonly contactDamage: number;
  readonly contactKnockback: number;
  readonly contactCooldownTicks: number;
  readonly ringIntervalTicks: number;
  readonly ringStopTicks: number;
  readonly ringOrbCount: number;
  readonly ringAngleStepDeg: number;
  readonly ringOrbSpeed: number;
  readonly ringOrbDamage: number;
  readonly ringOrbRadius: number;
  readonly ringOrbTtlTicks: number;
  readonly shoveDamage: number;
  readonly shoveSlowMult: number;
  readonly shoveSlowTicks: number;
  readonly shoveDeflectDeg: number;
}

/** The Big Roller — C6 §3. */
export const BIG_ROLLER_CONFIG: Readonly<BigRollerConfig> = Object.freeze({
  kind: "roller",
  actorKind: "big_roller",
  baseHp: 460,
  radius: ACTOR_STATS.big_roller.radius,
  mass: ACTOR_STATS.big_roller.baseMass,
  speed: 6.5,
  contactDamage: 14,
  contactKnockback: 8,
  contactCooldownTicks: 16, // 0.8 s
  ringIntervalTicks: 140, // 7.0 s
  ringStopTicks: 20, // 1.0 s
  ringOrbCount: 8,
  ringAngleStepDeg: 45,
  ringOrbSpeed: 6.5,
  ringOrbDamage: 11,
  ringOrbRadius: 0.22,
  ringOrbTtlTicks: 80, // 4 s
  shoveDamage: 6,
  shoveSlowMult: 0.5,
  shoveSlowTicks: 30, // 1.5 s
  shoveDeflectDeg: 15,
});

export const ELITE_CONFIGS: Readonly<Record<EliteKind, BigBullyConfig | BigRollerConfig>> =
  Object.freeze({
    bully: BIG_BULLY_CONFIG,
    roller: BIG_ROLLER_CONFIG,
  });
