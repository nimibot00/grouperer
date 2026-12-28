import type { GameEventCode } from "@grouperer/protocol";
import { EVENT_CODES } from "@grouperer/protocol";
import type { GameEvent } from "../events.js";

/** Gameplay event codes carried on the wire (C6 §6 / C7); single source from protocol. */
export const GAMEPLAY_EVENT_CODES: readonly GameEventCode[] = Object.freeze([...EVENT_CODES]);

/** Expected C6 §6 event code list, locked by tests. */
export const CONTRACT_EVENT_CODES: readonly GameEventCode[] = Object.freeze([
  "spawn_telegraph",
  "spawn",
  "beam",
  "hit",
  "kill",
  "orb_spawn",
  "orb_hit_player",
  "orb_blocked",
  "orb_hit_world",
  "orb_hit_hearth",
  "dash",
  "shove",
  "launch",
  "pinball_hit",
  "bonk",
  "wall_bonk",
  "slam_telegraph",
  "slam_impact",
  "charge_telegraph",
  "charge_impact",
  "charge_stun",
  "roller_ring",
  "boss_stomp_telegraph",
  "boss_stomp_impact",
  "boss_volley",
  "boss_shockwave_telegraph",
  "boss_shockwave_tick",
  "boss_summon",
  "boss_phase",
  "boss_death",
  "rune_pad_complete",
  "rune_error",
  "rune_solved",
  "ember_pickup",
  "ember_drop",
  "ember_roll",
  "ember_deposit",
  "ember_wrong_socket",
  "revive_complete",
  "downed",
  "out",
  "room_clear",
  "room_failed",
  "hearth_damage",
  "wave_start",
  "boon_acquired",
]);

/** Maps every internal GameEvent variant to its wire event code (used by the frame/event builder). */
export const INTERNAL_EVENT_CODE: Readonly<Record<GameEvent["type"], GameEventCode>> =
  Object.freeze({
    bonk: "bonk",
    wall_bonk: "wall_bonk",
    shove: "shove",
    launch: "launch",
    pinball_hit: "pinball_hit",
    beam: "beam",
    hit: "hit",
    melee_hit: "hit",
    slam_telegraph: "slam_telegraph",
    slam_impact: "slam_impact",
    hearth_damage: "hearth_damage",
    orb_spawn: "orb_spawn",
    orb_hit_player: "orb_hit_player",
    orb_blocked: "orb_blocked",
    orb_hit_hearth: "orb_hit_hearth",
    orb_hit_world: "orb_hit_world",
    spawn_telegraph: "spawn_telegraph",
    spawn: "spawn",
    wave_start: "wave_start",
    dash: "dash",
    downed: "downed",
    out: "out",
    room_clear: "room_clear",
    room_failed: "room_failed",
    rune_pad_complete: "rune_pad_complete",
    rune_error: "rune_error",
    rune_solved: "rune_solved",
    ember_pickup: "ember_pickup",
    ember_drop: "ember_drop",
    ember_roll: "ember_roll",
    ember_deposit: "ember_deposit",
    ember_wrong_socket: "ember_wrong_socket",
    revive_complete: "revive_complete",
    kill: "kill",
  });

export function eventCodeFor(event: GameEvent): GameEventCode {
  return INTERNAL_EVENT_CODE[event.type];
}
