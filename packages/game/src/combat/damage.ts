import type { CombatActor } from "../actors.js";
import {
  ALLY_BEAM_DAMAGE_PCT,
  DOORSTOP_MIN_BRACE_TICKS,
  DOORSTOP_REDUCTION_PER_TIER,
  PLAYER_HIT_IFRAMES_TICKS,
} from "../balance.js";
import { roundHalfUp } from "../math.js";

export type DamageSource = "enemy" | "ally_beam" | "environment";

export interface DamageOptions {
  readonly rawDamage: number;
  readonly source: DamageSource;
  /** Team Doorstop boon tier (0–2); only applies to players braced >= 8 ticks. */
  readonly doorstopTier?: number;
  /** Ally beam fraction (defaults to C4 0.5). */
  readonly allyBeamDamagePct?: number;
}

export interface DamageOutcome {
  /** Integer HP removed (0 if blocked/immune/clamped). */
  readonly applied: number;
  /** True when invulnerability frames absorbed the hit. */
  readonly blockedByInvulnerability: boolean;
  /** True when the target was already downed/out/dead and cannot be damaged. */
  readonly immune: boolean;
  /** True when this hit caused a player to become downed or an enemy to die. */
  readonly downed: boolean;
  /** True when ally-beam 1-HP clamp changed the damage. */
  readonly allyClamped: boolean;
  /** Damage absorbed by Doorstop on a braced player (before HP cap); 0 otherwise. */
  readonly doorstopBlocked: number;
}

export interface DamageResult {
  readonly target: CombatActor;
  readonly outcome: DamageOutcome;
}

export interface OrbContactResult {
  readonly target: CombatActor;
  /** True when a standing player body consumed the orb (including i-frame blocks). */
  readonly consumed: boolean;
  readonly outcome: DamageOutcome | null;
}

const NO_CHANGE = (target: CombatActor, outcome: DamageOutcome): DamageResult => ({
  target,
  outcome,
});

export function applyDamage(target: Readonly<CombatActor>, options: DamageOptions): DamageResult {
  if (target.status !== "up") {
    return NO_CHANGE(target, {
      applied: 0,
      blockedByInvulnerability: false,
      immune: true,
      downed: false,
      allyClamped: false,
      doorstopBlocked: 0,
    });
  }
  if (target.invulnerableTicks > 0) {
    return NO_CHANGE(target, {
      applied: 0,
      blockedByInvulnerability: true,
      immune: false,
      downed: false,
      allyClamped: false,
      doorstopBlocked: 0,
    });
  }
  if (!Number.isFinite(options.rawDamage) || options.rawDamage <= 0) {
    return NO_CHANGE(target, {
      applied: 0,
      blockedByInvulnerability: false,
      immune: true,
      downed: false,
      allyClamped: false,
      doorstopBlocked: 0,
    });
  }

  let damage = roundHalfUp(options.rawDamage * (target.damageTakenMult ?? 1));
  if (options.source === "ally_beam") {
    const pct = options.allyBeamDamagePct ?? ALLY_BEAM_DAMAGE_PCT;
    damage = Math.max(1, roundHalfUp(damage * pct));
  }
  let doorstopBlocked = 0;
  if (
    target.faction === "player" &&
    (options.doorstopTier ?? 0) > 0 &&
    target.braceTicks >= DOORSTOP_MIN_BRACE_TICKS
  ) {
    const tier = options.doorstopTier ?? 0;
    const beforeDoorstop = damage;
    damage = roundHalfUp(damage * (1 - DOORSTOP_REDUCTION_PER_TIER * tier));
    doorstopBlocked = Math.max(0, beforeDoorstop - damage);
  }

  let allyClamped = false;
  if (options.source === "ally_beam") {
    // Friendly fire can never reduce an ally below 1 HP.
    const maxDamage = Math.max(0, target.hp - 1);
    if (damage > maxDamage) {
      damage = maxDamage;
      allyClamped = true;
    }
  }

  // HP actually removed is capped at current HP (overkill does not inflate `applied`).
  damage = Math.min(damage, target.hp);
  if (damage <= 0) {
    return NO_CHANGE(target, {
      applied: 0,
      blockedByInvulnerability: false,
      immune: false,
      downed: false,
      allyClamped,
      doorstopBlocked: 0,
    });
  }

  const hpAfter = target.hp - damage;
  const isPlayer = target.faction === "player";
  const dies = hpAfter === 0;
  const status = dies ? (isPlayer ? "downed" : "dead") : target.status;
  const nextTarget: CombatActor = {
    ...target,
    hp: hpAfter,
    status,
    solid: status !== "dead",
    invulnerableTicks: isPlayer
      ? Math.max(target.invulnerableTicks, PLAYER_HIT_IFRAMES_TICKS)
      : target.invulnerableTicks,
    // Downed/out/dead actors are never braced.
    braceTicks: status === "up" ? target.braceTicks : 0,
  };

  return {
    target: nextTarget,
    outcome: {
      applied: damage,
      blockedByInvulnerability: false,
      immune: false,
      downed: dies,
      allyClamped,
      doorstopBlocked,
    },
  };
}

/**
 * Enemy orb contact (C1 section 5): orbs only interact with standing players.
 * A standing player always consumes the orb; i-frames consume it for 0 damage.
 * Downed/out players are passed through.
 */
export function applyOrbContact(
  target: Readonly<CombatActor>,
  rawDamage: number,
  doorstopTier = 0,
): OrbContactResult {
  if (target.faction !== "player" || target.status !== "up") {
    return { target, consumed: false, outcome: null };
  }
  const result = applyDamage(target, { rawDamage, source: "enemy", doorstopTier });
  return { target: result.target, consumed: true, outcome: result.outcome };
}
