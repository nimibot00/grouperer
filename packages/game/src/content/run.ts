import type { PlayerStats } from "@grouperer/protocol";
import { BASE_PLAYER_HP } from "../balance.js";

/** Run lifecycle timings and caps (C3 §3-4). All deadlines are server epoch ms. */
export const RUN_CONFIG = Object.freeze({
  voteDeadlineMs: 20_000,
  singleOptionCountdownMs: 3_000,
  lobbyDisconnectGraceMs: 60_000,
  allDisconnectAbandonMs: 20_000,
  zeroInputAbandonMs: 300_000,
  idleRoomExpireMs: 2 * 60 * 60 * 1000,
  runHardCapMs: 45 * 60 * 1000,
  emptyRoomExpireMs: 60_000,
  maxPlayers: 4,
  startHp: BASE_PLAYER_HP,
  boonPickMax: 5,
});

export type AwardStatKey = keyof Pick<
  PlayerStats,
  "stationaryDamageBlocked" | "pinballHits" | "revives" | "wallBonks" | "friendlyBumps"
>;

export interface AwardDefinition {
  readonly id: string;
  readonly title: string;
  readonly quip: string;
  readonly stat: AwardStatKey;
}

/** Fixed C3 §5 awards: one instance each, highest stat > 0, ties lowest player id. */
export const AWARD_DEFINITIONS: readonly AwardDefinition[] = Object.freeze([
  Object.freeze({
    id: "doorstop_of_the_year",
    title: "Doorstop of the Year",
    quip: "Held the line without moving an inch.",
    stat: "stationaryDamageBlocked",
  }),
  Object.freeze({
    id: "pinball_wizard",
    title: "Pinball Wizard",
    quip: "Turned enemies into projectiles.",
    stat: "pinballHits",
  }),
  Object.freeze({
    id: "best_supporting_actor",
    title: "Best Supporting Actor",
    quip: "First on the scene with a helping hand.",
    stat: "revives",
  }),
  Object.freeze({
    id: "wall_inspector",
    title: "Wall Inspector",
    quip: "Bonk.",
    stat: "wallBonks",
  }),
  Object.freeze({
    id: "trip_hazard",
    title: "Trip Hazard",
    quip: "Bumped friends with exceptional commitment.",
    stat: "friendlyBumps",
  }),
]);
