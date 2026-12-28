import { ACTOR_STATS } from "../balance.js";
import type { EnemyKindForContent } from "./enemyKinds.js";

export type BossKind = "long_night";
export type BossAbilityKind = "stomp" | "volley" | "shockwave";
export type BossPhase = 1 | 2 | 3;

export interface BossAddWaveConfig {
  readonly hpFraction: number;
  readonly adds: readonly { readonly kind: EnemyKindForContent; readonly count: number }[];
}

export interface BossAbilityConfig {
  readonly kind: BossAbilityKind;
  readonly legalPhases: readonly BossPhase[];
  readonly windupTicks: number;
  readonly damage: number;
  readonly knockback: number;
}

export interface TheLongNightConfig {
  readonly kind: BossKind;
  readonly baseHp: number;
  readonly radius: number;
  readonly mass: number;
  readonly speed: number;
  readonly contactDamage: number;
  readonly contactKnockback: number;
  readonly contactCooldownTicks: number;
  readonly addTelegraphTicks: number;
  /** Phase boundaries: P1 > 0.66, P2 0.66-0.33, P3 < 0.33. */
  readonly phaseThresholds: readonly [number, number];
  readonly addWaves: readonly BossAddWaveConfig[];
  readonly abilityCooldownTicksByPhase: Readonly<Record<BossPhase, number>>;
  readonly abilities: Readonly<Record<BossAbilityKind, BossAbilityConfig>>;
  readonly stompRadius: number;
  readonly volleyOrbCountByPhase: Readonly<Record<BossPhase, number>>;
  readonly volleySpreadDeg: number;
  readonly volleyOrbSpeed: number;
  readonly volleyOrbRadius: number;
  readonly volleyOrbTtlTicks: number;
  readonly shockwaveStartRadius: number;
  readonly shockwaveEndRadius: number;
  readonly shockwaveSpeed: number;
  readonly shockwaveDurationTicks: number;
  readonly shockwaveHitBand: number;
  readonly maxSameAbilityInRow: number;
  readonly enemyCapForAdds: number;
}

/** The Long Night — final boss (C6 §4). */
const LONG_NIGHT_CONFIG: TheLongNightConfig = {
  kind: "long_night",
  baseHp: 1600,
  radius: ACTOR_STATS.long_night.radius,
  mass: ACTOR_STATS.long_night.baseMass,
  speed: 1.4,
  contactDamage: 12,
  contactKnockback: 8,
  contactCooldownTicks: 18, // 0.9 s
  addTelegraphTicks: 24, // 1.2 s
  phaseThresholds: [0.66, 0.33],
  addWaves: [
    {
      hpFraction: 0.66,
      adds: [
        { kind: "gloomling", count: 2 },
        { kind: "skitter", count: 2 },
      ],
    },
    {
      hpFraction: 0.33,
      adds: [
        { kind: "gloomling", count: 2 },
        { kind: "skitter", count: 2 },
      ],
    },
    {
      hpFraction: 0.15,
      adds: [
        { kind: "gloomling", count: 2 },
        { kind: "skitter", count: 1 },
      ],
    },
  ],
  abilityCooldownTicksByPhase: { 1: 90, 2: 80, 3: 64 },
  abilities: {
    stomp: {
      kind: "stomp",
      legalPhases: [1, 2, 3],
      windupTicks: 20,
      damage: 24,
      knockback: 9,
    },
    volley: {
      kind: "volley",
      legalPhases: [1, 2, 3],
      windupTicks: 14,
      damage: 12,
      knockback: 0,
    },
    shockwave: {
      kind: "shockwave",
      legalPhases: [2, 3],
      windupTicks: 16,
      damage: 16,
      knockback: 6,
    },
  },
  stompRadius: 3.8,
  volleyOrbCountByPhase: { 1: 6, 2: 6, 3: 8 },
  volleySpreadDeg: 60,
  volleyOrbSpeed: 6,
  volleyOrbRadius: 0.25,
  volleyOrbTtlTicks: 80,
  shockwaveStartRadius: 2.5,
  shockwaveEndRadius: 8.5,
  shockwaveSpeed: 12,
  shockwaveDurationTicks: 10,
  shockwaveHitBand: 0.45,
  maxSameAbilityInRow: 2,
  enemyCapForAdds: 40,
};

export const THE_LONG_NIGHT_CONFIG: Readonly<TheLongNightConfig> = Object.freeze(LONG_NIGHT_CONFIG);

export const BOSS_CONFIGS: Readonly<Record<BossKind, TheLongNightConfig>> = Object.freeze({
  long_night: THE_LONG_NIGHT_CONFIG,
});

/** Phase for a given hp/maxHp ratio: P1 > 0.66, P2 0.66-0.33, P3 < 0.33. */
export function bossPhaseFor(hp: number, maxHp: number): BossPhase {
  const ratio = maxHp > 0 ? hp / maxHp : 0;
  if (ratio > 0.66) return 1;
  if (ratio >= 0.33) return 2;
  return 3;
}
