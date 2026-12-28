import {
  ENEMY_KIND_CODES,
  type FrameEnemyKind,
  type FrameProjectileKind,
  type GameEvents,
  type GameEventTuple,
  INPUT_LIMITS,
  PROJECTILE_KIND_CODES,
} from "@grouperer/protocol";
import { eventCodeFor } from "../content/events.js";
import type { GameEvent } from "../events.js";

function r(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function i(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function enemyCode(kind: string): number {
  return (ENEMY_KIND_CODES as Readonly<Record<string, number>>)[kind] ?? 0;
}

function projectileCode(kind: string): number {
  return (PROJECTILE_KIND_CODES as Readonly<Record<string, number>>)[kind] ?? 0;
}

/**
 * Convert an internal authoritative event to its compact wire tuple
 * `[eventCode, ...args]` (C6 §6 / C7 §3). Positional args are stable per event code.
 */
export function toGameEventTuple(event: GameEvent): GameEventTuple {
  const tuple: unknown[] = [eventCodeFor(event)];
  switch (event.type) {
    case "bonk":
      tuple.push(event.playerId, event.otherId, r(event.x), r(event.z));
      break;
    case "wall_bonk":
      tuple.push(event.playerId);
      break;
    case "shove":
      tuple.push(
        event.playerId,
        event.enemyId,
        event.damage,
        r(event.speed),
        event.launched ? 1 : 0,
        r(event.x),
        r(event.z),
      );
      break;
    case "launch":
      tuple.push(event.playerId, event.enemyId, r(event.speed));
      break;
    case "pinball_hit":
      tuple.push(
        event.launchedBy,
        event.attackerId,
        event.victimId,
        event.damage,
        r(event.x),
        r(event.z),
      );
      break;
    case "beam":
      tuple.push(
        event.shooterId,
        event.beamIndex,
        r(event.fromX),
        r(event.fromZ),
        r(event.toX),
        r(event.toZ),
        event.hits.map((hit) => [hit.enemyId, r(hit.x), r(hit.z)]),
        event.allyHits.map((hit) => [hit.targetId, r(hit.x), r(hit.z)]),
        event.blocked ? 1 : 0,
      );
      break;
    case "hit":
      tuple.push(
        event.shooterId,
        event.targetId,
        event.damage,
        event.source === "ally_beam" ? 1 : 0,
        r(event.x),
        r(event.z),
      );
      break;
    case "melee_hit":
      tuple.push(
        event.enemyId,
        event.targetId,
        event.damage,
        r(event.x),
        r(event.z),
        ...(event.doorstopBlocked !== undefined && event.doorstopBlocked > 0
          ? [event.doorstopBlocked]
          : []),
      );
      break;
    case "slam_telegraph":
      tuple.push(event.enemyId, r(event.x), r(event.z), r(event.radius), i(event.endTick));
      break;
    case "slam_impact":
      tuple.push(
        event.enemyId,
        r(event.x),
        r(event.z),
        r(event.radius),
        [...event.playerIds],
        event.hearthHit ? 1 : 0,
      );
      break;
    case "charge_telegraph":
      tuple.push(r(event.fromX), r(event.fromZ), r(event.toX), r(event.toZ), r(event.width));
      break;
    case "charge_impact":
      tuple.push(
        event.enemyId,
        r(event.x),
        r(event.z),
        event.hitPlayerId ?? -1,
        event.stunned ? 1 : 0,
      );
      break;
    case "charge_stun":
      tuple.push(event.enemyId, r(event.x), r(event.z), i(event.durationTicks));
      break;
    case "roller_ring":
      tuple.push(event.enemyId, r(event.x), r(event.z), i(event.orbCount));
      break;
    case "boss_stomp_telegraph":
      tuple.push(event.enemyId, r(event.x), r(event.z), r(event.radius), i(event.endTick));
      break;
    case "boss_stomp_impact":
      tuple.push(event.enemyId, r(event.x), r(event.z), r(event.radius), [...event.playerIds]);
      break;
    case "boss_volley":
      tuple.push(
        event.enemyId,
        r(event.x),
        r(event.z),
        i(event.orbCount),
        r(event.targetX),
        r(event.targetZ),
      );
      break;
    case "boss_shockwave_telegraph":
      tuple.push(
        event.enemyId,
        r(event.x),
        r(event.z),
        r(event.startRadius),
        r(event.endRadius),
        i(event.endTick),
      );
      break;
    case "boss_shockwave_tick":
      tuple.push(event.enemyId, r(event.x), r(event.z), r(event.radius), [...event.playerIds]);
      break;
    case "boss_summon":
      tuple.push(
        event.enemyId,
        i(event.portal),
        r(event.x),
        r(event.z),
        i(event.count),
        i(event.waveIndex),
        i(event.endTick),
      );
      break;
    case "boss_phase":
      tuple.push(event.enemyId, event.phase, r(event.x), r(event.z));
      break;
    case "boss_death":
      tuple.push(event.enemyId, r(event.x), r(event.z));
      break;
    case "hearth_damage":
      tuple.push(i(event.amount), i(event.hp), r(event.x), r(event.z), event.source);
      break;
    case "orb_spawn":
      tuple.push(
        i(event.projectileId),
        event.ownerId,
        projectileCode(event.kind),
        r(event.x),
        r(event.z),
        r(event.vx),
        r(event.vz),
        i(event.ttlTicks),
      );
      break;
    case "orb_hit_player":
      tuple.push(
        i(event.projectileId),
        event.ownerId,
        event.targetId,
        i(event.damage),
        r(event.x),
        r(event.z),
      );
      break;
    case "orb_blocked":
      tuple.push(i(event.projectileId), event.ownerId, event.targetId, r(event.x), r(event.z));
      break;
    case "orb_hit_hearth":
      tuple.push(i(event.projectileId), event.ownerId, i(event.damage), r(event.x), r(event.z));
      break;
    case "orb_hit_world":
      tuple.push(i(event.projectileId), event.ownerId, r(event.x), r(event.z));
      break;
    case "spawn_telegraph":
      tuple.push(i(event.portal), r(event.x), r(event.z), i(event.endTick), i(event.count));
      break;
    case "spawn":
      tuple.push(event.enemyId, enemyCode(event.kind), r(event.x), r(event.z), i(event.portal));
      break;
    case "wave_start":
      tuple.push(i(event.waveIndex), i(event.wavesTotal));
      break;
    case "dash":
      tuple.push(event.playerId, r(event.x), r(event.z));
      break;
    case "downed":
    case "out":
      tuple.push(event.playerId, r(event.x), r(event.z));
      break;
    case "room_clear":
      tuple.push(event.roomType, i(event.tick));
      break;
    case "room_failed":
      tuple.push(event.reason, i(event.tick));
      break;
    case "rune_pad_complete":
      tuple.push(i(event.padIndex), event.glyph);
      break;
    case "rune_error":
      tuple.push(i(event.padIndex), event.glyph);
      break;
    case "rune_solved":
      tuple.push(i(event.padsLit));
      break;
    case "ember_pickup":
      tuple.push(i(event.emberId), event.playerId, r(event.x), r(event.z));
      break;
    case "ember_drop":
      tuple.push(
        i(event.emberId),
        event.playerId,
        r(event.x),
        r(event.z),
        r(event.dirX),
        r(event.dirZ),
      );
      break;
    case "ember_roll":
      tuple.push(
        i(event.emberId),
        r(event.x),
        r(event.z),
        r(event.dirX),
        r(event.dirZ),
        r(event.distance),
      );
      break;
    case "ember_deposit":
      tuple.push(i(event.emberId), i(event.socketId), event.playerId, r(event.x), r(event.z));
      break;
    case "ember_wrong_socket":
      tuple.push(i(event.emberId), i(event.socketId), event.playerId, r(event.x), r(event.z));
      break;
    case "revive_complete":
      tuple.push(event.reviverId, event.targetId, r(event.x), r(event.z));
      break;
    case "kill":
      tuple.push(event.killerId, event.enemyId, r(event.x), r(event.z));
      break;
  }
  return tuple as GameEventTuple;
}

/** Build one ordered, capped event batch for a 20 Hz tick (C7 §3; ≤128 events). */
export function buildGameEvents(
  epoch: number,
  tick: number,
  events: readonly GameEvent[],
): GameEvents {
  const ev = events.slice(0, INPUT_LIMITS.maxEventBatch).map((event) => toGameEventTuple(event));
  return {
    e: Math.max(0, Math.trunc(Number.isFinite(epoch) ? epoch : 0)),
    t: Math.max(0, Math.trunc(Number.isFinite(tick) ? tick : 0)),
    ev,
  };
}

export type { FrameEnemyKind, FrameProjectileKind };
