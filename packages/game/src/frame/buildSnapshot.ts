import type {
  BoonView,
  MapNodeView,
  MapView,
  Notice,
  ResultsView,
  RoomMeta,
  RoomScene,
  RoomSnapshot,
  VoteOption,
  VoteView,
} from "@grouperer/protocol";
import type { BoonId } from "../content/boons.js";
import { ownedBoonList } from "../content/boons.js";
import { buildBoonCard } from "../content/rewards.js";
import { RUN_CONFIG } from "../content/run.js";
import type { RoomScriptType, RoomState } from "../room/types.js";
import type { RunState } from "../run/engine.js";

function r2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function int(value: number, min = 0): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.trunc(value));
}

export function objectiveTextForRoom(room: RoomState): string {
  switch (room.roomType) {
    case "attack":
      return "Clear the room.";
    case "defend":
      return "Defend the Hearth.";
    case "puzzle_rune":
      return "Complete the rune sequence.";
    case "puzzle_ember":
      return "Deliver the embers to their sockets.";
    case "elite":
      return "Defeat the elite.";
    case "boss":
      return "Defeat The Long Night.";
    default:
      return "Complete the room.";
  }
}

function objectiveKindOf(roomType: RoomScriptType): RoomScene["objectiveKind"] {
  return roomType;
}

function mapView(state: RunState): MapView {
  const map = state.map;
  if (map === null) throw new Error("missing map for snapshot");
  const nodes: MapNodeView[] = map.nodes.map((node) => ({
    id: node.id,
    layer: node.layer,
    type: node.type,
    name: node.name,
    x: node.x,
    ...(node.eliteKind !== undefined ? { eliteKind: node.eliteKind } : {}),
  }));
  return {
    nodes,
    edges: map.edges.map((edge) => [edge[0], edge[1]] as [string, string]),
    reachable: state.phase === "map" ? [...state.reachableNodeIds] : [],
    current: state.currentNodeId,
  };
}

function voteView(state: RunState, viewerId: string): VoteView | undefined {
  const vote = state.vote;
  if (vote === null) return undefined;
  if (state.phase !== "map" && state.phase !== "reward") return undefined;
  const options: VoteOption[] = [];
  if (vote.kind === "map") {
    for (const optionId of vote.options) {
      const node = state.map?.nodes.find((candidate) => candidate.id === optionId);
      if (!node) continue;
      options.push({
        id: node.id,
        label: node.name,
        sublabel: node.type === "elite" && node.eliteKind ? node.eliteKind : node.type,
        icon: node.type,
      });
    }
  } else {
    for (const optionId of vote.options) {
      const card = buildBoonCard(optionId as BoonId, state.boons);
      options.push({
        id: optionId,
        label: card.name,
        rarity: card.rarity,
        tierBefore: card.currentTier,
        tierAfter: card.nextTier,
        description: card.description,
      });
    }
  }
  return {
    id: vote.id,
    kind: vote.kind,
    options,
    votes: { ...vote.votes },
    yourVote: vote.votes[viewerId] ?? null,
    deadlineMs: int(vote.deadlineMs),
    connectedCount: state.players.filter((player) => player.connected).length,
  };
}

function resultsView(state: RunState): ResultsView | undefined {
  const results = state.results;
  if (results === null || state.phase !== "results") return undefined;
  return {
    outcome: results.outcome,
    reason: results.reason,
    durationMs: int(results.durationMs),
    roomsCleared: int(results.roomsCleared),
    seed: results.seed,
    boons: results.boons.map((boon) => ({ id: boon.id, tier: boon.tier })),
    team: { ...results.team },
    players: results.players.map((player) => ({
      playerId: player.playerId,
      name: player.name,
      color: player.color,
      symbol: player.symbol,
      stats: { ...player.stats },
      awards: player.awards.map((award) => ({
        id: award.id,
        title: award.title,
        quip: award.quip,
      })),
    })),
  };
}

export interface BuildRoomSnapshotOptions {
  /** Server epoch ms (snapshot serverNow / countdowns). */
  readonly serverNow: number;
  /** Recipient player id (snapshot `you.playerId` and `yourVote`). */
  readonly viewerId: string;
  /** Optional explicit snapshot version; defaults to RunState.version. */
  readonly version?: number;
  readonly notice?: Notice;
}

/** Build a versioned per-player room snapshot (C7 §3) from the pure run state. */
export function buildRoomSnapshot(
  state: RunState,
  options: BuildRoomSnapshotOptions,
): RoomSnapshot {
  const youId = options.viewerId;
  const hostId = state.hostId ?? state.players[0]?.id ?? "host";
  const inRun = state.phase !== "lobby" && state.runSeed !== null && state.map !== null;
  const players = [...state.players]
    .sort((a, b) => a.joinSeq - b.joinSeq || a.actorId - b.actorId)
    .map((player) => ({
      id: player.id,
      name: player.name,
      color: player.color,
      symbol: player.symbol,
      isHost: state.hostId === player.id,
      connected: player.connected,
      ...(inRun
        ? {
            hp: int(player.hp),
            maxHp: Math.max(1, int(player.maxHp)),
            status: player.status,
          }
        : {}),
    }));

  const run = inRun
    ? {
        seed: state.runSeed ?? "",
        currentNodeId: state.currentNodeId,
        clearedNodeIds: [...state.clearedNodeIds],
        boons: ownedBoonList(state.boons).map(
          (boon): BoonView => ({ id: boon.id, tier: boon.tier }),
        ),
        roomsCleared: int(state.roomsCleared),
        elapsedMs:
          state.results !== null
            ? int(state.results.durationMs)
            : state.runStartedAtMs !== null
              ? int(Math.max(0, options.serverNow - state.runStartedAtMs))
              : 0,
      }
    : undefined;

  const room = state.currentRoom;
  let roomMeta: RoomMeta | undefined;
  let roomScene: RoomScene | undefined;
  if (state.phase === "room" && room !== null) {
    const roomState = room.roomState;
    const connectedCount = Math.max(
      1,
      Math.min(RUN_CONFIG.maxPlayers, state.players.filter((player) => player.connected).length),
    );
    roomMeta = {
      nodeId: room.nodeId,
      type: room.spec.mapType,
      title: room.spec.title,
      roomPhase: roomState.phase,
      objectiveText: objectiveTextForRoom(roomState),
      playerCount: connectedCount,
    };
    const layout = roomState.layout;
    roomScene = {
      archetype: layout.archetype,
      halfW: layout.halfW,
      halfD: layout.halfD,
      staticCircles: layout.staticCircles.map((circle) => ({
        x: r2(circle.x),
        z: r2(circle.z),
        r: circle.r,
        kind: circle.kind,
      })),
      portals: layout.portals.map((portal) => ({ x: r2(portal.x), z: r2(portal.z) })),
      playerSpawns: Array.from({ length: 4 }, (_, index) => {
        const spawn = layout.playerSpawns[index] ?? layout.playerSpawns[0] ?? { x: 0, z: 0 };
        return { x: r2(spawn.x), z: r2(spawn.z) };
      }),
      ...(layout.bossSpawn !== undefined
        ? { bossSpawn: { x: r2(layout.bossSpawn.x), z: r2(layout.bossSpawn.z) } }
        : {}),
      objectiveKind: objectiveKindOf(roomState.roomType),
    };
  }

  const vote = voteView(state, youId);
  const singleOption =
    state.phase === "map" && state.singleOption !== null
      ? {
          nodeId: state.singleOption.nodeId,
          deadlineMs: int(state.singleOption.deadlineMs),
        }
      : undefined;
  const results = resultsView(state);

  return {
    v: int(options.version ?? state.version),
    serverNow: int(options.serverNow),
    phase: state.phase,
    room: {
      code: state.roomCode,
      hostId,
      maxPlayers: RUN_CONFIG.maxPlayers as 4,
    },
    you: { playerId: youId },
    players,
    ...(run !== undefined ? { run } : {}),
    ...(state.map !== null && inRun ? { map: mapView(state) } : {}),
    ...(roomMeta !== undefined ? { roomMeta } : {}),
    ...(roomScene !== undefined ? { roomScene } : {}),
    ...(vote !== undefined ? { vote } : {}),
    ...(singleOption !== undefined ? { singleOption } : {}),
    ...(results !== undefined ? { results } : {}),
    ...(options.notice !== undefined ? { notice: options.notice } : {}),
  };
}
