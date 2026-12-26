import {
  type ActorKind,
  type CombatActor,
  LAUNCHABLE_KINDS,
  SHOVE_IMMOVABLE_KINDS,
} from "../actors.js";
import {
  HEAVY_SHOVE_DAMAGE,
  LAUNCH_HIT_DAMAGE,
  LAUNCH_MAX_HITS,
  LAUNCH_MAX_TICKS,
  LAUNCH_MIN_SPEED,
  LAUNCH_SELF_DAMAGE,
  MAX_LAUNCHED_ENEMIES,
  SHOVE_BASE_DAMAGE,
  SHOVE_BASE_SPEED,
  SHOVE_LAUNCH_THRESHOLD,
  SHOVE_MASS_DIVISOR,
} from "../balance.js";
import { applyDamage } from "../combat/damage.js";
import type { GameEvent } from "../events.js";
import { clampKnockback } from "./collision.js";

const LAUNCHABLE = new Set<ActorKind>(LAUNCHABLE_KINDS);
const SHOVE_IMMOVABLE = new Set<ActorKind>(SHOVE_IMMOVABLE_KINDS);
const CONTACT_EPSILON = 1e-9;

export interface ActiveDash {
  readonly playerId: number;
  /** Increments for each dash; used with enemy id to shove once per enemy per dash. */
  readonly dashId: number;
  readonly dirX: number;
  readonly dirZ: number;
  /** Shoulder Pads multipliers (default 1). */
  readonly shoveDamageMult?: number;
  readonly shoveForceMult?: number;
}

export interface DashShoveResult {
  readonly actors: CombatActor[];
  readonly events: GameEvent[];
  readonly newHitKeys: string[];
}

export interface LaunchedContactsResult {
  readonly actors: CombatActor[];
  readonly events: GameEvent[];
}

export function shoveHitKey(playerId: number, dashId: number, enemyId: number): string {
  return `${playerId}:${dashId}:${enemyId}`;
}

/** Speed scaling by target mass: 1 / (1 + mass/4). */
export function shoveSpeedFor(baseSpeed: number, targetMass: number): number {
  return baseSpeed / (1 + Math.max(0, targetMass) / SHOVE_MASS_DIVISOR);
}

function byId(actors: Iterable<CombatActor>): CombatActor[] {
  return [...actors].sort((a, b) => a.id - b.id);
}

/**
 * Apply dash-shove hits for active dashing players against overlapping live enemies.
 * Each player+dash+enemy combination is processed at most once (keys returned for the caller to remember).
 */
export function applyDashShoves(
  actors: readonly CombatActor[],
  dashes: readonly ActiveDash[],
  alreadyHit: ReadonlySet<string>,
): DashShoveResult {
  const map = new Map<number, CombatActor>();
  for (const actor of byId(actors)) map.set(actor.id, actor);

  const events: GameEvent[] = [];
  const newHitKeys: string[] = [];
  const seenKeys = new Set(alreadyHit);
  const sortedDashes = [...dashes].sort((a, b) => a.playerId - b.playerId || a.dashId - b.dashId);

  for (const dash of sortedDashes) {
    const player = map.get(dash.playerId);
    if (player?.faction !== "player" || player.status !== "up" || !player.solid) continue;
    const dirLength = Math.hypot(dash.dirX, dash.dirZ);
    if (!Number.isFinite(dirLength) || dirLength <= 1e-9) continue;
    const dirX = dash.dirX / dirLength;
    const dirZ = dash.dirZ / dirLength;
    const damageMult = dash.shoveDamageMult ?? 1;
    const forceMult = dash.shoveForceMult ?? 1;

    const enemyIds = byId(map.values())
      .filter((actor) => actor.faction === "enemy" && actor.status === "up" && actor.solid)
      .map((actor) => actor.id);

    for (const enemyId of enemyIds) {
      const key = shoveHitKey(dash.playerId, dash.dashId, enemyId);
      if (seenKeys.has(key)) continue;
      const enemy = map.get(enemyId);
      if (enemy?.status !== "up" || !enemy.solid) continue;
      const dist = Math.hypot(enemy.x - player.x, enemy.z - player.z);
      if (dist > player.radius + enemy.radius + CONTACT_EPSILON) continue;

      seenKeys.add(key);
      newHitKeys.push(key);

      const immovable = SHOVE_IMMOVABLE.has(enemy.kind);
      const roller = enemy.kind === "big_roller";
      // Big Bully, The Long Night, and Big Roller take fixed heavy shove damage (C6).
      const rawDamage = immovable || roller ? HEAVY_SHOVE_DAMAGE : SHOVE_BASE_DAMAGE * damageMult;
      const damageResult = applyDamage(enemy, { rawDamage, source: "enemy" });
      let updated = damageResult.target;
      let speed = 0;
      let launched = false;

      if (!immovable && !roller && updated.status === "up") {
        speed = shoveSpeedFor(SHOVE_BASE_SPEED * forceMult, updated.baseMass);
        const kb = clampKnockback(updated.kbX + dirX * speed, updated.kbZ + dirZ * speed);
        updated = { ...updated, kbX: kb.x, kbZ: kb.z };
        const launchedCount = [...map.values()].filter(
          (actor) =>
            actor.faction === "enemy" && actor.status === "up" && actor.launchTicksRemaining > 0,
        ).length;
        if (
          LAUNCHABLE.has(updated.kind) &&
          Math.hypot(kb.x, kb.z) >= SHOVE_LAUNCH_THRESHOLD &&
          launchedCount < MAX_LAUNCHED_ENEMIES
        ) {
          launched = true;
          updated = {
            ...updated,
            launchedBy: dash.playerId,
            launchHits: 0,
            launchTicksRemaining: LAUNCH_MAX_TICKS,
            launchVictims: [],
          };
        }
      }

      map.set(updated.id, updated);
      events.push({
        type: "shove",
        playerId: dash.playerId,
        enemyId: updated.id,
        damage: damageResult.outcome.applied,
        speed,
        launched,
        x: enemy.x,
        z: enemy.z,
      });
      if (launched) {
        events.push({ type: "launch", playerId: dash.playerId, enemyId: updated.id, speed });
      }
      if (updated.status === "dead") {
        events.push({
          type: "kill",
          killerId: dash.playerId,
          enemyId: updated.id,
          x: enemy.x,
          z: enemy.z,
        });
      }
    }
  }

  return { actors: byId(map.values()), events, newHitKeys };
}

/**
 * Resolve launched-enemy contacts (pinball) on actors that are overlapping before separation.
 * Each launched enemy can damage up to two new enemies; each contact deals 8 to the victim and 3 to itself.
 */
export function resolveLaunchedContacts(actors: readonly CombatActor[]): LaunchedContactsResult {
  const map = new Map<number, CombatActor>();
  for (const actor of byId(actors)) map.set(actor.id, actor);

  const events: GameEvent[] = [];
  const launchedIds = byId(map.values())
    .filter(
      (actor) =>
        actor.faction === "enemy" &&
        actor.status === "up" &&
        actor.solid &&
        actor.launchTicksRemaining > 0,
    )
    .map((actor) => actor.id);

  for (const launchedId of launchedIds) {
    const initial = map.get(launchedId);
    if (!initial) continue;
    const otherIds = byId(map.values())
      .filter(
        (actor) =>
          actor.id !== launchedId &&
          actor.faction === "enemy" &&
          actor.status === "up" &&
          actor.solid,
      )
      .map((actor) => actor.id);

    for (const targetId of otherIds) {
      const attacker = map.get(launchedId);
      const victim = map.get(targetId);
      if (
        !attacker ||
        !victim ||
        attacker.status !== "up" ||
        !attacker.solid ||
        attacker.launchTicksRemaining <= 0 ||
        victim.status !== "up" ||
        !victim.solid ||
        attacker.launchVictims.includes(victim.id)
      ) {
        continue;
      }
      const dist = Math.hypot(attacker.x - victim.x, attacker.z - victim.z);
      if (dist > attacker.radius + victim.radius + CONTACT_EPSILON) continue;

      const launchedBy = attacker.launchedBy ?? -1;
      const victimResult = applyDamage(victim, { rawDamage: LAUNCH_HIT_DAMAGE, source: "enemy" });
      const attackerResult = applyDamage(attacker, {
        rawDamage: LAUNCH_SELF_DAMAGE,
        source: "enemy",
      });
      const newVictim = victimResult.target;
      const hits = attacker.launchHits + 1;
      const victims = [...attacker.launchVictims, newVictim.id];
      const launchEnds = hits >= LAUNCH_MAX_HITS || attackerResult.target.status === "dead";
      const newAttacker: CombatActor = launchEnds
        ? {
            ...attackerResult.target,
            launchHits: hits,
            launchTicksRemaining: 0,
            launchedBy: null,
            launchVictims: [],
          }
        : {
            ...attackerResult.target,
            launchHits: hits,
            launchVictims: victims,
          };

      map.set(newVictim.id, newVictim);
      map.set(newAttacker.id, newAttacker);

      events.push({
        type: "pinball_hit",
        launchedBy,
        attackerId: newAttacker.id,
        victimId: newVictim.id,
        damage: victimResult.outcome.applied,
        x: victim.x,
        z: victim.z,
      });
      if (newVictim.status === "dead") {
        events.push({
          type: "kill",
          killerId: launchedBy,
          enemyId: newVictim.id,
          x: victim.x,
          z: victim.z,
        });
      }
      // A launched enemy dying to its own pinball self-damage is not credited to any player.
    }
  }

  return { actors: byId(map.values()), events };
}

/** Decrement launch timers by one tick; expiry or slow knockback clears launched state. */
export function advanceLaunches(actors: readonly CombatActor[]): CombatActor[] {
  return byId(actors).map((actor) => {
    if (actor.launchTicksRemaining <= 0) return actor;
    const remaining = actor.launchTicksRemaining - 1;
    const tooSlow = Math.hypot(actor.kbX, actor.kbZ) < LAUNCH_MIN_SPEED;
    if (remaining > 0 && !tooSlow && actor.status === "up") {
      return { ...actor, launchTicksRemaining: remaining };
    }
    return {
      ...actor,
      launchTicksRemaining: 0,
      launchHits: 0,
      launchedBy: null,
      launchVictims: [],
    };
  });
}
