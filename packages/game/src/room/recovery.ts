import { BLEEDOUT_TICKS, SPAWN_IFRAMES_TICKS } from "../balance.js";
import type { TeamModifiers } from "../content/modifiers.js";
import type { LayoutSpec } from "../generators/roomTypes.js";
import { roundHalfUp } from "../math.js";
import type { RoomPlayerState } from "./types.js";

export const ROOM_CLEAR_REVIVE_HP_PCT = 0.35;

/**
 * Room-clear recovery (C2 §5, C6 §5):
 * - standing players heal round(maxHp × roomClearHealPct), capped at maxHp;
 * - downed/out players are placed at their spawn slot with
 *   max(1, round(maxHp × 0.35)) HP, standing, 20-tick i-frames, bleed/revive cleared.
 * Returns new player states; the input array is not mutated.
 */
export function applyRoomClearRecovery(
  players: readonly RoomPlayerState[],
  layout: LayoutSpec,
  modifiers: Pick<TeamModifiers, "roomClearHealPct">,
): RoomPlayerState[] {
  return [...players]
    .sort((a, b) => a.id - b.id)
    .map((player) => {
      const actor = player.actor;
      if (actor.status === "up") {
        const heal = roundHalfUp(actor.maxHp * modifiers.roomClearHealPct);
        if (heal <= 0) return { ...player };
        return {
          ...player,
          actor: { ...actor, hp: Math.min(actor.maxHp, actor.hp + heal) },
        };
      }
      const slot = player.slot % Math.max(1, layout.playerSpawns.length);
      const spawn = layout.playerSpawns[slot] ?? layout.playerSpawns[0] ?? { x: 0, z: 0 };
      const revivedHp = Math.max(1, roundHalfUp(actor.maxHp * ROOM_CLEAR_REVIVE_HP_PCT));
      return {
        ...player,
        actor: {
          ...actor,
          x: spawn.x,
          z: spawn.z,
          hp: revivedHp,
          status: "up",
          solid: true,
          invulnerableTicks: SPAWN_IFRAMES_TICKS,
          braceTicks: 0,
          kbX: 0,
          kbZ: 0,
        },
        sim: {
          ...player.sim,
          x: spawn.x,
          z: spawn.z,
          dashTicksRemaining: 0,
          dashIFrameTicksRemaining: 0,
          dashCooldownTicks: 0,
        },
        reviveAnchor: null,
        rechannelLock: 0,
        bleedoutTicks: 0,
        fireCooldown: 0,
      };
    });
}

export const ROOM_BLEEDOUT_TICKS = BLEEDOUT_TICKS;
