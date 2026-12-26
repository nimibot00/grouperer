/**
 * Starting balance values for normal enemies (C6 section 2). Structural behavior lives in
 * the AI module; numbers are tuned here / in the content registry (F-018).
 */
export interface MeleeEnemyConfig {
  readonly kind: "gloomling" | "skitter";
  readonly speed: number;
  /** Edge-to-edge reach to start a windup. */
  readonly reach: number;
  /** Extra edge-gap slack allowed at the strike tick before the strike whiffs. */
  readonly strikeReachSlack: number;
  readonly windupTicks: number;
  readonly recoverTicks: number;
  readonly damagePlayer: number;
  readonly damageHearth: number;
}

export const GLOOMLING_CONFIG: MeleeEnemyConfig = {
  kind: "gloomling",
  speed: 2.9,
  reach: 0.25,
  strikeReachSlack: 0.25,
  windupTicks: 6,
  recoverTicks: 10,
  damagePlayer: 8,
  damageHearth: 6,
};

export const SKITTER_CONFIG: MeleeEnemyConfig = {
  kind: "skitter",
  speed: 4.8,
  reach: 0.15,
  strikeReachSlack: 0.25,
  windupTicks: 4,
  recoverTicks: 7,
  damagePlayer: 7,
  damageHearth: 7,
};

export const SPITTER_CONFIG = {
  speed: 2.4,
  minRange: 6,
  maxRange: 10,
  attackMinRange: 5,
  attackMaxRange: 11,
  windupTicks: 12,
  cooldownTicks: 48,
  orbRadius: 0.22,
  orbSpeed: 7,
  orbDamage: 12,
  orbTtlTicks: 80,
} as const;

export const BULWARK_CONFIG = {
  speed: 1.7,
  slamPlayerGap: 0.6,
  slamWindupTicks: 18,
  slamRecoverTicks: 24,
  slamCooldownTicks: 56,
  slamRadius: 3.2,
  slamDamagePlayer: 20,
  slamDamageHearth: 18,
  slamKnockback: 6,
} as const;
