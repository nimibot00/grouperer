import type { PlayerStats, TeamStats } from "@grouperer/protocol";
import {
  type Color,
  createEmptyPlayerStats,
  createEmptyTeamStats,
  type SymbolName,
} from "@grouperer/protocol";
import { AWARD_DEFINITIONS } from "../content/run.js";

export interface RunPlayerState {
  readonly id: string;
  readonly name: string;
  readonly slot: number;
  readonly actorId: number;
  readonly color: Color;
  readonly symbol: SymbolName;
  readonly joinSeq: number;
  readonly connected: boolean;
  readonly disconnectedAtMs: number | null;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: "up" | "down" | "out";
}

export interface RunStatsBook {
  readonly players: Readonly<Record<string, PlayerStats>>;
  readonly team: TeamStats;
}

export interface RunResultsPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly color: Color;
  readonly symbol: SymbolName;
  readonly stats: PlayerStats;
  readonly awards: readonly {
    readonly id: string;
    readonly title: string;
    readonly quip: string;
  }[];
}

export interface RunResults {
  readonly outcome: "victory" | "defeat";
  readonly reason: "boss_defeated" | "wipe" | "hearth_destroyed" | "time_cap";
  readonly durationMs: number;
  readonly roomsCleared: number;
  readonly seed: string;
  readonly boons: readonly { readonly id: string; readonly tier: number }[];
  readonly team: TeamStats;
  readonly players: readonly RunResultsPlayer[];
}

export function createRunStats(players: readonly RunPlayerState[]): RunStatsBook {
  const book: Record<string, PlayerStats> = {};
  for (const player of players) {
    book[player.id] = createEmptyPlayerStats();
  }
  return { players: book, team: createEmptyTeamStats() };
}

const TEAM_STAT_KEYS: readonly (keyof TeamStats)[] = [
  "kills",
  "revives",
  "downs",
  "shoveLaunches",
  "pinballHits",
  "friendlyBumps",
  "wallBonks",
  "hearthDamageTaken",
];

const PLAYER_STAT_KEYS: readonly (keyof PlayerStats)[] = [
  "kills",
  "damageDealt",
  "revives",
  "downs",
  "pinballHits",
  "friendlyBumps",
  "wallBonks",
  "stationaryDamageBlocked",
];

/** Merge one room's stats into the run totals, keyed by actor id -> roster slot. */
export function mergeRoomStats(
  stats: RunStatsBook,
  roomStats: {
    readonly players: Readonly<Record<number, PlayerStats>>;
    readonly team: TeamStats;
  },
  players: readonly RunPlayerState[],
): RunStatsBook {
  const nextPlayers: Record<string, PlayerStats> = {};
  for (const [key, value] of Object.entries(stats.players)) {
    nextPlayers[key] = { ...value };
  }
  for (const player of players) {
    if (nextPlayers[player.id] === undefined) nextPlayers[player.id] = createEmptyPlayerStats();
  }
  const byActor = new Map<number, string>();
  for (const player of players) byActor.set(player.actorId, player.id);
  for (const [actorKey, roomPlayerStats] of Object.entries(roomStats.players)) {
    const playerId = byActor.get(Number(actorKey));
    if (playerId === undefined) continue;
    const current = nextPlayers[playerId] ?? createEmptyPlayerStats();
    const merged: Record<string, number> = { ...current };
    for (const key of PLAYER_STAT_KEYS) {
      merged[key] = (current[key] ?? 0) + (roomPlayerStats[key] ?? 0);
    }
    nextPlayers[playerId] = merged as unknown as PlayerStats;
  }
  const team: Record<string, number> = { ...stats.team };
  for (const key of TEAM_STAT_KEYS) {
    team[key] = (stats.team[key] ?? 0) + (roomStats.team[key] ?? 0);
  }
  return { players: nextPlayers, team: team as unknown as TeamStats };
}

export function computeResults(options: {
  readonly outcome: "victory" | "defeat";
  readonly reason: RunResults["reason"];
  readonly durationMs: number;
  readonly roomsCleared: number;
  readonly seed: string;
  readonly boons: readonly { readonly id: string; readonly tier: number }[];
  readonly stats: RunStatsBook;
  readonly players: readonly RunPlayerState[];
}): RunResults {
  const roster = [...options.players].sort(
    (a, b) => a.joinSeq - b.joinSeq || a.actorId - b.actorId,
  );
  const awardsByPlayer = new Map<string, { id: string; title: string; quip: string }[]>();
  for (const player of roster) awardsByPlayer.set(player.id, []);

  for (const award of AWARD_DEFINITIONS) {
    let bestPlayer: RunPlayerState | null = null;
    let bestValue = 0;
    for (const player of roster) {
      const stats = options.stats.players[player.id] ?? createEmptyPlayerStats();
      const value = stats[award.stat];
      if (
        value > bestValue ||
        (value === bestValue &&
          value > 0 &&
          bestPlayer !== null &&
          player.actorId < bestPlayer.actorId)
      ) {
        bestValue = value;
        bestPlayer = player;
      }
    }
    if (bestPlayer !== null && bestValue > 0) {
      awardsByPlayer.get(bestPlayer.id)?.push({
        id: award.id,
        title: award.title,
        quip: award.quip,
      });
    }
  }

  return {
    outcome: options.outcome,
    reason: options.reason,
    durationMs: Math.max(0, options.durationMs),
    roomsCleared: options.roomsCleared,
    seed: options.seed,
    boons: options.boons,
    team: { ...options.stats.team },
    players: roster.map((player) => ({
      playerId: player.id,
      name: player.name,
      color: player.color,
      symbol: player.symbol,
      stats: { ...(options.stats.players[player.id] ?? createEmptyPlayerStats()) },
      awards: awardsByPlayer.get(player.id) ?? [],
    })),
  };
}
