import type { PlayerStats, TeamStats } from "@grouperer/protocol";
import { createEmptyPlayerStats, createEmptyTeamStats } from "@grouperer/protocol";
import type { GameEvent } from "./events.js";

/** Per-player stats for the run, keyed by player actor id. Mutated only by the owning world tick. */
export type PlayerStatsBook = Record<number, PlayerStats>;

export function createPlayerStatsBook(playerIds: readonly number[]): PlayerStatsBook {
  const book: PlayerStatsBook = {};
  for (const id of playerIds) book[id] = createEmptyPlayerStats();
  return book;
}

export function createTeamStatsBook(): TeamStats {
  return createEmptyTeamStats();
}

/** Apply the stat deltas carried by one event (C3 section 5, C1 section 6). */
export function creditEvent(stats: PlayerStatsBook, team: TeamStats, event: GameEvent): void {
  switch (event.type) {
    case "bonk": {
      const player = stats[event.playerId];
      if (player) player.friendlyBumps += 1;
      team.friendlyBumps += 1;
      break;
    }
    case "wall_bonk": {
      const player = stats[event.playerId];
      if (player) player.wallBonks += 1;
      team.wallBonks += 1;
      break;
    }
    case "shove": {
      const player = stats[event.playerId];
      if (player) player.damageDealt += event.damage;
      break;
    }
    case "launch": {
      team.shoveLaunches += 1;
      break;
    }
    case "pinball_hit": {
      const player = stats[event.launchedBy];
      if (player) player.pinballHits += 1;
      team.pinballHits += 1;
      break;
    }
    case "hit": {
      // damageDealt tracks damage dealt to enemies (ally-beam friendly fire is not a score).
      if (event.source === "beam") {
        const player = stats[event.shooterId];
        if (player) player.damageDealt += event.damage;
      } else if ((event.doorstopBlocked ?? 0) > 0) {
        const target = stats[event.targetId];
        if (target) target.stationaryDamageBlocked += event.doorstopBlocked ?? 0;
      }
      break;
    }
    case "melee_hit": {
      if ((event.doorstopBlocked ?? 0) > 0) {
        const target = stats[event.targetId];
        if (target) target.stationaryDamageBlocked += event.doorstopBlocked ?? 0;
      }
      break;
    }
    case "slam_impact": {
      for (const [key, value] of Object.entries(event.doorstopBlockedByPlayer ?? {})) {
        const target = stats[Number(key)];
        if (target) target.stationaryDamageBlocked += value;
      }
      break;
    }
    case "orb_hit_player": {
      if ((event.doorstopBlocked ?? 0) > 0) {
        const target = stats[event.targetId];
        if (target) target.stationaryDamageBlocked += event.doorstopBlocked ?? 0;
      }
      break;
    }
    case "hearth_damage": {
      team.hearthDamageTaken += event.amount;
      break;
    }
    case "downed": {
      const player = stats[event.playerId];
      if (player) player.downs += 1;
      team.downs += 1;
      break;
    }
    case "revive_complete": {
      const reviver = stats[event.reviverId];
      if (reviver) reviver.revives += 1;
      team.revives += 1;
      break;
    }
    case "kill": {
      const player = stats[event.killerId];
      if (player) player.kills += 1;
      team.kills += 1;
      break;
    }
  }
}

export function creditEvents(
  stats: PlayerStatsBook,
  team: TeamStats,
  events: readonly GameEvent[],
): void {
  for (const event of events) creditEvent(stats, team, event);
}
