import type {
  Color,
  ErrorCode,
  InputFrame,
  PlayerStats,
  ProtocolError,
  SymbolName,
  TeamStats,
} from "@grouperer/protocol";
import {
  COLORS,
  errorPayload,
  normalizeDisplayName,
  ROOM_CODE_ALPHABET,
  SYMBOLS,
} from "@grouperer/protocol";
import type { BoonId, OwnedBoons } from "../content/boons.js";
import { BOON_IMMEDIATE_HP_PER_PICK, ownedBoonList } from "../content/boons.js";
import { fastBalance } from "../content/fastBalance.js";
import { generateBoonOffer, pickBoon } from "../content/rewards.js";
import { RUN_CONFIG } from "../content/run.js";
import type { MapNode, MapSpec } from "../generators/map.js";
import { generateMap } from "../generators/map.js";
import { rngForStream } from "../rng.js";
import { createRoomState } from "../room/createRoom.js";
import { stepRoom } from "../room/stepRoom.js";
import type { RoomInputs, RoomState } from "../room/types.js";
import type { RunPlayerState, RunResults, RunStatsBook } from "./results.js";
import { computeResults, createRunStats, mergeRoomStats } from "./results.js";
import type { GeneratedRunRoom } from "./roomSpec.js";
import { generateRunRoomSpec } from "./roomSpec.js";
import type { VoteState } from "./votes.js";
import { castVoteInState, createVote, evaluateVote } from "./votes.js";

export type RunPhase = "lobby" | "map" | "room" | "reward" | "results";

export interface SingleOptionState {
  readonly nodeId: string;
  readonly deadlineMs: number;
}

export interface CurrentRoomRuntime {
  readonly nodeId: string;
  readonly spec: GeneratedRunRoom;
  readonly roomState: RoomState;
}

export interface RunState {
  readonly roomCode: string;
  readonly phase: RunPhase;
  readonly hostId: string | null;
  readonly players: readonly RunPlayerState[];
  readonly joinCounter: number;
  readonly runCounter: number;
  readonly runSeed: string | null;
  readonly map: MapSpec | null;
  readonly currentNodeId: string | null;
  readonly clearedNodeIds: readonly string[];
  readonly boons: OwnedBoons;
  readonly roomsCleared: number;
  readonly stats: RunStatsBook;
  readonly results: RunResults | null;
  readonly vote: VoteState | null;
  readonly closedVoteIds: readonly string[];
  readonly singleOption: SingleOptionState | null;
  readonly reachableNodeIds: readonly string[];
  readonly currentRoom: CurrentRoomRuntime | null;
  readonly runStartedAtMs: number | null;
  /** Timestamp of the last accepted player input (for the 5-minute idle abandon). */
  readonly lastInputAtMs: number;
  readonly lastActivityAtMs: number;
  readonly allDisconnectedAtMs: number | null;
  readonly emptySinceMs: number | null;
  readonly expired: boolean;
  readonly closed: boolean;
  readonly inputEpoch: number;
  /** Optional seed override consumed by the next game:start (tests/headless runs). */
  readonly presetSeed: string | null;
  readonly lastNowMs: number;
  /** Monotonic state version (increments on accepted changes/ticks). */
  readonly version: number;
}

export interface RunPlayerInit {
  readonly id: string;
  readonly name: string;
  readonly connected?: boolean;
  readonly slot?: number;
  readonly joinSeq?: number;
}

export interface CreateRunOptions {
  readonly roomCode: string;
  readonly nowMs: number;
  readonly players?: readonly RunPlayerInit[];
  /** Optional fixed seed for the first game:start (used by headless/bot runs). */
  readonly seed?: string;
}

export type RunCommand =
  | { readonly type: "room:join"; readonly playerId: string; readonly name: string }
  | { readonly type: "room:leave"; readonly playerId: string }
  | { readonly type: "lobby:kick"; readonly playerId: string; readonly targetId: string }
  | { readonly type: "game:start"; readonly playerId: string }
  | {
      readonly type: "vote:cast";
      readonly playerId: string;
      readonly voteId: string;
      readonly option: string;
    }
  | { readonly type: "map:enter"; readonly playerId: string }
  | { readonly type: "run:abandon"; readonly playerId: string }
  | { readonly type: "game:rematch"; readonly playerId: string }
  | { readonly type: "game:toLobby"; readonly playerId: string }
  | { readonly type: "player:connect"; readonly playerId: string }
  | { readonly type: "player:disconnect"; readonly playerId: string };

export type RunCommandResult =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly state: RunState; readonly error: ProtocolError };

export interface RunTickResult {
  readonly state: RunState;
  readonly events: readonly ReturnType<typeof stepRoom>["events"][number][];
}

function fail(state: RunState, code: ErrorCode): RunCommandResult {
  return { ok: false, state, error: errorPayload(code) };
}

function ok(state: RunState): RunCommandResult {
  return { ok: true, state };
}

function connectedPlayers(players: readonly RunPlayerState[]): RunPlayerState[] {
  return players.filter((player) => player.connected);
}

function connectedIds(state: RunState): string[] {
  return connectedPlayers(state.players).map((player) => player.id);
}

function earliestConnected(players: readonly RunPlayerState[]): string | null {
  let best: RunPlayerState | null = null;
  for (const player of players) {
    if (!player.connected) continue;
    if (
      best === null ||
      player.joinSeq < best.joinSeq ||
      (player.joinSeq === best.joinSeq && player.actorId < best.actorId)
    ) {
      best = player;
    }
  }
  return best?.id ?? null;
}

/** Keep the current host if still connected; otherwise migrate to earliest connected. */
function migrateHost(
  players: readonly RunPlayerState[],
  currentHostId: string | null,
): string | null {
  if (currentHostId !== null) {
    const host = players.find((player) => player.id === currentHostId);
    if (host?.connected) return currentHostId;
  }
  return earliestConnected(players);
}

function playerById(state: RunState, playerId: string): RunPlayerState | null {
  return state.players.find((player) => player.id === playerId) ?? null;
}

function nextFreeSlot(players: readonly RunPlayerState[]): number | null {
  const used = new Set(players.map((player) => player.slot));
  for (let slot = 0; slot < RUN_CONFIG.maxPlayers; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  return null;
}

function makePlayer(options: {
  readonly id: string;
  readonly name: string;
  readonly slot: number;
  readonly joinSeq: number;
  readonly connected: boolean;
  readonly nowMs: number;
}): RunPlayerState {
  return {
    id: options.id,
    name: options.name,
    slot: options.slot,
    actorId: options.slot + 1,
    color: (COLORS[options.slot] ?? COLORS[0]) as Color,
    symbol: (SYMBOLS[options.slot] ?? SYMBOLS[0]) as SymbolName,
    joinSeq: options.joinSeq,
    connected: options.connected,
    disconnectedAtMs: options.connected ? null : options.nowMs,
    hp: RUN_CONFIG.startHp,
    maxHp: RUN_CONFIG.startHp,
    status: "up",
  };
}

export function createRun(options: CreateRunOptions): RunState {
  if (typeof options.roomCode !== "string" || options.roomCode.length === 0) {
    throw new RangeError("roomCode must be a non-empty string");
  }
  if (!Number.isFinite(options.nowMs)) throw new RangeError("nowMs must be finite");
  const initPlayers = options.players ?? [];
  if (initPlayers.length > RUN_CONFIG.maxPlayers) {
    throw new RangeError("room supports at most 4 players");
  }
  const ids = new Set<string>();
  const slots = new Set<number>();
  const players: RunPlayerState[] = [];
  let joinCounter = 0;
  for (const init of initPlayers) {
    if (typeof init.id !== "string" || init.id.length === 0) {
      throw new RangeError("player id must be non-empty");
    }
    if (ids.has(init.id)) throw new RangeError(`duplicate player id ${init.id}`);
    ids.add(init.id);
    let slot = init.slot;
    if (slot === undefined) {
      const free = nextFreeSlot(players);
      if (free === null) throw new RangeError("room supports at most 4 players");
      slot = free;
    } else if (!Number.isInteger(slot) || slot < 0 || slot >= RUN_CONFIG.maxPlayers) {
      throw new RangeError("player slot must be 0-3");
    } else if (slots.has(slot)) {
      throw new RangeError(`duplicate player slot ${slot}`);
    }
    slots.add(slot);
    const joinSeq = init.joinSeq ?? joinCounter;
    joinCounter = Math.max(joinCounter, joinSeq + 1);
    players.push(
      makePlayer({
        id: init.id,
        name: init.name,
        slot,
        joinSeq,
        connected: init.connected ?? true,
        nowMs: options.nowMs,
      }),
    );
  }
  players.sort((a, b) => a.joinSeq - b.joinSeq || a.actorId - b.actorId);
  return {
    roomCode: options.roomCode,
    phase: "lobby",
    hostId: earliestConnected(players),
    players,
    joinCounter,
    runCounter: 0,
    runSeed: null,
    map: null,
    currentNodeId: null,
    clearedNodeIds: [],
    boons: {},
    roomsCleared: 0,
    stats: createRunStats(players),
    results: null,
    vote: null,
    closedVoteIds: [],
    singleOption: null,
    reachableNodeIds: [],
    currentRoom: null,
    runStartedAtMs: null,
    lastInputAtMs: options.nowMs,
    lastActivityAtMs: options.nowMs,
    allDisconnectedAtMs: null,
    emptySinceMs: players.length === 0 ? options.nowMs : null,
    expired: false,
    closed: false,
    inputEpoch: 0,
    presetSeed: options.seed ?? null,
    lastNowMs: options.nowMs,
    version: 0,
  };
}

/** Deterministic 6-char seed from the protocol seed alphabet. */
export function generateRunSeed(roomCode: string, nowMs: number, runCounter: number): string {
  const rng = rngForStream(`run-seed|${roomCode}|${nowMs}|${runCounter}`, "seed");
  let seed = "";
  for (let i = 0; i < 6; i += 1) {
    seed += ROOM_CODE_ALPHABET[rng.int(ROOM_CODE_ALPHABET.length)] ?? "A";
  }
  return seed;
}

function nodeById(map: MapSpec | null, nodeId: string | null): MapNode | null {
  if (map === null || nodeId === null) return null;
  return map.nodes.find((node) => node.id === nodeId) ?? null;
}

function reachableFrom(map: MapSpec, nodeId: string | null): string[] {
  const ids =
    nodeId === null
      ? [...map.startNodeIds]
      : map.edges.filter((edge) => edge[0] === nodeId).map((edge) => edge[1]);
  const colOf = new Map(map.nodes.map((node) => [node.id, node.col]));
  return ids.sort(
    (a, b) => (colOf.get(a) ?? 0) - (colOf.get(b) ?? 0) || (a < b ? -1 : a > b ? 1 : 0),
  );
}

function openMapPhase(state: RunState, nowMs: number): RunState {
  const map = state.map;
  if (map === null) return { ...state, phase: "map", vote: null, singleOption: null };
  const reachable = reachableFrom(map, state.currentNodeId);
  if (reachable.length === 0) {
    return {
      ...state,
      phase: "map",
      vote: null,
      singleOption: null,
      reachableNodeIds: [],
    };
  }
  if (reachable.length === 1) {
    const nodeId = reachable[0];
    if (nodeId === undefined) throw new Error("missing reachable node");
    return {
      ...state,
      phase: "map",
      vote: null,
      singleOption: {
        nodeId,
        deadlineMs: nowMs + RUN_CONFIG.singleOptionCountdownMs,
      },
      reachableNodeIds: reachable,
    };
  }
  const firstNode = nodeById(map, reachable[0] ?? null);
  const layer = firstNode?.layer ?? 1;
  const vote = createVote(
    `map:L${layer}`,
    "map",
    reachable,
    nowMs,
    nowMs + (fastBalance()?.voteDeadlineMs ?? RUN_CONFIG.voteDeadlineMs),
  );
  return {
    ...state,
    phase: "map",
    vote,
    singleOption: null,
    reachableNodeIds: reachable,
  };
}

function actorStatusToRunStatus(status: string): "up" | "down" | "out" {
  if (status === "downed") return "down";
  if (status === "out") return "out";
  return "up";
}

function runStatusToActorStatus(status: "up" | "down" | "out"): "up" | "downed" | "out" {
  if (status === "down") return "downed";
  return status;
}

function syncPlayersFromRoom(
  players: readonly RunPlayerState[],
  roomState: RoomState,
): RunPlayerState[] {
  const byActor = new Map(roomState.players.map((player) => [player.id, player.actor]));
  return players.map((player) => {
    const actor = byActor.get(player.actorId);
    if (!actor) return player;
    return {
      ...player,
      hp: actor.hp,
      maxHp: actor.maxHp,
      status: actorStatusToRunStatus(actor.status),
    };
  });
}

function enterRoom(state: RunState, nodeId: string, nowMs: number): RunState {
  const map = state.map;
  const node = nodeById(map, nodeId);
  if (map === null || node === null || state.runSeed === null) return state;
  const connectedCount = Math.max(1, Math.min(RUN_CONFIG.maxPlayers, connectedIds(state).length));
  const spec = generateRunRoomSpec(state.runSeed, node, connectedCount);
  const roomState = createRoomState({
    runSeed: state.runSeed,
    nodeId,
    roomType: spec.roomType,
    depth: node.layer,
    layout: spec.layout,
    encounter: spec.encounter,
    ...(spec.puzzle !== undefined ? { puzzle: spec.puzzle } : {}),
    players: state.players.map((player) => ({
      id: player.actorId,
      hp: player.hp,
      maxHp: player.maxHp,
      status: runStatusToActorStatus(player.status),
    })),
    boons: state.boons,
  });
  return {
    ...state,
    phase: "room",
    currentNodeId: nodeId,
    vote: null,
    singleOption: null,
    reachableNodeIds: [],
    currentRoom: { nodeId, spec, roomState },
    lastInputAtMs: nowMs,
    inputEpoch: state.inputEpoch + 1,
  };
}

function resultsState(
  state: RunState,
  outcome: "victory" | "defeat",
  reason: RunResults["reason"],
  nowMs: number,
): RunState {
  if (state.runSeed === null) return state;
  const durationMs = Math.max(0, nowMs - (state.runStartedAtMs ?? nowMs));
  const results = computeResults({
    outcome,
    reason,
    durationMs,
    roomsCleared: state.clearedNodeIds.length,
    seed: state.runSeed,
    boons: ownedBoonList(state.boons),
    stats: state.stats,
    players: state.players,
  });
  return {
    ...state,
    phase: "results",
    results,
    vote: null,
    singleOption: null,
    reachableNodeIds: [],
    currentRoom: null,
    lastActivityAtMs: nowMs,
    allDisconnectedAtMs:
      connectedPlayers(state.players).length === 0 ? (state.allDisconnectedAtMs ?? nowMs) : null,
  };
}

function finalizeRoomEnd(state: RunState, roomState: RoomState, nowMs: number): RunState {
  const room = state.currentRoom;
  if (!room) return state;
  const mergedStats = mergeRoomStats(state.stats, roomState.stats, state.players);
  const base: RunState = { ...state, stats: mergedStats, currentRoom: null };
  if (roomState.phase === "failed") {
    const reason = (roomState.failureReason ?? "wipe") as RunResults["reason"];
    return resultsState(base, "defeat", reason, nowMs);
  }
  const node = nodeById(base.map, room.nodeId);
  if (node?.type === "boss") {
    return resultsState(base, "victory", "boss_defeated", nowMs);
  }
  const offer = generateBoonOffer(
    base.runSeed ?? "",
    room.nodeId,
    node?.type ?? "attack",
    base.boons,
  );
  if (offer.length === 0) return openMapPhase(base, nowMs);
  const vote = createVote(
    `reward:${room.nodeId}`,
    "reward",
    offer,
    nowMs,
    nowMs + (fastBalance()?.voteDeadlineMs ?? RUN_CONFIG.voteDeadlineMs),
  );
  return {
    ...base,
    phase: "reward",
    vote,
    singleOption: null,
    reachableNodeIds: [],
    results: null,
  };
}

function applyRewardChoice(state: RunState, choice: string, nowMs: number): RunState {
  const boonId = choice as BoonId;
  const boons = pickBoon(state.boons, boonId);
  let players = state.players;
  if (boonId === "hearty_stew") {
    const bonus = BOON_IMMEDIATE_HP_PER_PICK;
    players = players.map((player) => {
      const maxHp = player.maxHp + bonus;
      const hp = player.status === "up" ? Math.min(maxHp, player.hp + bonus) : player.hp;
      return { ...player, maxHp, hp };
    });
  }
  return openMapPhase({ ...state, boons, players, vote: null }, nowMs);
}

function applyVoteResolution(state: RunState, choice: string, nowMs: number): RunState {
  const vote = state.vote;
  if (!vote?.resolved) return state;
  const closedVoteIds = state.closedVoteIds.includes(vote.id)
    ? state.closedVoteIds
    : [...state.closedVoteIds, vote.id];
  const base: RunState = { ...state, vote: null, closedVoteIds };
  if (vote.kind === "map") return enterRoom(base, choice, nowMs);
  return applyRewardChoice(base, choice, nowMs);
}

function resetPlayerForLobby(player: RunPlayerState): RunPlayerState {
  return { ...player, hp: RUN_CONFIG.startHp, maxHp: RUN_CONFIG.startHp, status: "up" };
}

function abandonToLobby(state: RunState, nowMs: number): RunState {
  const kept = connectedPlayers(state.players).map(resetPlayerForLobby);
  const hostId = migrateHost(kept, state.hostId);
  return {
    ...state,
    phase: "lobby",
    hostId,
    players: kept,
    runSeed: null,
    map: null,
    currentNodeId: null,
    clearedNodeIds: [],
    boons: {},
    roomsCleared: 0,
    stats: createRunStats(kept),
    results: null,
    vote: null,
    closedVoteIds: [],
    singleOption: null,
    reachableNodeIds: [],
    currentRoom: null,
    runStartedAtMs: null,
    lastInputAtMs: nowMs,
    lastActivityAtMs: nowMs,
    allDisconnectedAtMs: null,
    emptySinceMs: kept.length === 0 ? nowMs : null,
    expired: false,
    closed: false,
    inputEpoch: 0,
    presetSeed: null,
  };
}

function startRunWithMap(
  state: RunState,
  players: readonly RunPlayerState[],
  seed: string,
  nowMs: number,
  runCounter: number,
): RunState {
  const map = generateMap(seed);
  const resetPlayers = players.map(resetPlayerForLobby);
  const base: RunState = {
    ...state,
    phase: "map",
    hostId: migrateHost(resetPlayers, state.hostId),
    players: resetPlayers,
    runCounter,
    runSeed: seed,
    map,
    currentNodeId: null,
    clearedNodeIds: [],
    boons: {},
    roomsCleared: 0,
    stats: createRunStats(resetPlayers),
    results: null,
    vote: null,
    closedVoteIds: [],
    singleOption: null,
    reachableNodeIds: [],
    currentRoom: null,
    runStartedAtMs: nowMs,
    lastInputAtMs: nowMs,
    lastActivityAtMs: nowMs,
    allDisconnectedAtMs: null,
    emptySinceMs: null,
    expired: false,
    closed: false,
    inputEpoch: 0,
    presetSeed: null,
    lastNowMs: nowMs,
  };
  return openMapPhase(base, nowMs);
}

function requireHost(state: RunState, playerId: string): ErrorCode | null {
  const player = playerById(state, playerId);
  if (player === null) return "NOT_IN_ROOM";
  if (state.hostId !== playerId || !player.connected) return "NOT_HOST";
  return null;
}

function commandRoomJoin(
  state: RunState,
  playerId: string,
  rawName: string,
  nowMs: number,
): RunCommandResult {
  if (state.phase !== "lobby") return fail(state, "RUN_IN_PROGRESS");
  if (playerById(state, playerId) !== null) return fail(state, "ALREADY_IN_ROOM");
  const name = normalizeDisplayName(rawName);
  if (name === null) return fail(state, "NAME_INVALID");
  const folded = name.toLowerCase();
  if (state.players.some((player) => player.name.toLowerCase() === folded)) {
    return fail(state, "NAME_TAKEN");
  }
  if (state.players.length >= RUN_CONFIG.maxPlayers) return fail(state, "ROOM_FULL");
  const slot = nextFreeSlot(state.players);
  if (slot === null) return fail(state, "ROOM_FULL");
  const joined = makePlayer({
    id: playerId,
    name,
    slot,
    joinSeq: state.joinCounter,
    connected: true,
    nowMs,
  });
  const players = [...state.players, joined].sort(
    (a, b) => a.joinSeq - b.joinSeq || a.actorId - b.actorId,
  );
  const stats = createRunStats(players);
  return ok({
    ...state,
    players,
    joinCounter: state.joinCounter + 1,
    hostId: migrateHost(players, state.hostId),
    stats,
    emptySinceMs: null,
    lastActivityAtMs: nowMs,
  });
}

function commandRoomLeave(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  if (state.phase !== "lobby" && state.phase !== "results") return fail(state, "INVALID_PHASE");
  const player = playerById(state, playerId);
  if (player === null) return fail(state, "NOT_IN_ROOM");
  const players = state.players.filter((candidate) => candidate.id !== playerId);
  const hostId = migrateHost(players, state.hostId);
  const empty = players.length === 0;
  return ok({
    ...state,
    players,
    hostId,
    closed: empty ? true : state.closed,
    expired: empty ? true : state.expired,
    emptySinceMs: empty ? nowMs : state.emptySinceMs,
    lastActivityAtMs: nowMs,
  });
}

function commandLobbyKick(
  state: RunState,
  playerId: string,
  targetId: string,
  nowMs: number,
): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "lobby") return fail(state, "INVALID_PHASE");
  if (!state.players.some((player) => player.id === targetId)) return fail(state, "NOT_IN_ROOM");
  if (targetId === playerId) return fail(state, "INVALID_OPTION");
  const players = state.players.filter((player) => player.id !== targetId);
  return ok({
    ...state,
    players,
    stats: createRunStats(players),
    lastActivityAtMs: nowMs,
  });
}

function commandGameStart(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "lobby") return fail(state, "INVALID_PHASE");
  const connected = connectedPlayers(state.players);
  if (connected.length < 1 || connected.length > RUN_CONFIG.maxPlayers) {
    return fail(state, "INVALID_STATE");
  }
  const runCounter = state.runCounter + 1;
  const fast = fastBalance();
  const seed =
    state.presetSeed ??
    (fast !== null ? fast.seed : generateRunSeed(state.roomCode, nowMs, runCounter));
  if (seed.length === 0 || seed.length > 64) return fail(state, "INVALID_STATE");
  return ok(startRunWithMap(state, connected, seed, nowMs, runCounter));
}

function commandVoteCast(
  state: RunState,
  playerId: string,
  voteId: string,
  option: string,
  nowMs: number,
): RunCommandResult {
  if (state.closedVoteIds.includes(voteId)) return fail(state, "VOTE_CLOSED");
  if (state.phase !== "map" && state.phase !== "reward") return fail(state, "INVALID_PHASE");
  const vote = state.vote;
  if (vote === null) return fail(state, "NOTHING_TO_DO");
  if (vote.id !== voteId) return fail(state, "INVALID_STATE");
  if (vote.resolved) return fail(state, "VOTE_CLOSED");
  if (nowMs >= vote.deadlineMs) return fail(state, "VOTE_CLOSED");
  const player = playerById(state, playerId);
  if (player === null || !player.connected) return fail(state, "NOT_IN_ROOM");
  if (!vote.options.includes(option)) return fail(state, "INVALID_OPTION");
  const runSeed = state.runSeed ?? "";
  const nextVote = castVoteInState(
    vote,
    playerId,
    option,
    connectedIds(state),
    state.hostId,
    runSeed,
    nowMs,
  );
  let next: RunState = { ...state, vote: nextVote, lastActivityAtMs: nowMs };
  if (nextVote.resolved) {
    next = applyVoteResolution(next, nextVote.resolved.choice, nowMs);
  }
  return ok(next);
}

function commandMapEnter(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "map") return fail(state, "INVALID_PHASE");
  const single = state.singleOption;
  if (single === null) return fail(state, "INVALID_STATE");
  return ok({
    ...enterRoom({ ...state, singleOption: null }, single.nodeId, nowMs),
    lastActivityAtMs: nowMs,
  });
}

function commandRunAbandon(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "map" && state.phase !== "room" && state.phase !== "reward") {
    return fail(state, "INVALID_PHASE");
  }
  return ok(abandonToLobby(state, nowMs));
}

function commandGameRematch(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "results") return fail(state, "INVALID_PHASE");
  const connected = connectedPlayers(state.players);
  if (connected.length < 1 || connected.length > RUN_CONFIG.maxPlayers) {
    return fail(state, "INVALID_STATE");
  }
  const runCounter = state.runCounter + 1;
  const seed = generateRunSeed(state.roomCode, nowMs, runCounter);
  return ok(
    startRunWithMap(
      {
        ...state,
        // Drop offline players from the roster on rematch; slots of connected players stay.
        players: connected,
        presetSeed: null,
      },
      connected,
      seed,
      nowMs,
      runCounter,
    ),
  );
}

function commandGameToLobby(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const hostError = requireHost(state, playerId);
  if (hostError !== null) return fail(state, hostError);
  if (state.phase !== "results") return fail(state, "INVALID_PHASE");
  return ok(abandonToLobby({ ...state, hostId: state.hostId }, nowMs));
}

function commandPlayerConnect(state: RunState, playerId: string, nowMs: number): RunCommandResult {
  const player = playerById(state, playerId);
  if (player === null) return fail(state, "NOT_IN_ROOM");
  if (player.connected) return ok({ ...state, lastActivityAtMs: nowMs });
  const players = state.players.map((candidate) =>
    candidate.id === playerId
      ? { ...candidate, connected: true, disconnectedAtMs: null }
      : candidate,
  );
  const anyConnected = connectedPlayers(players).length > 0;
  return ok({
    ...state,
    players,
    hostId: migrateHost(players, state.hostId),
    allDisconnectedAtMs: anyConnected ? null : state.allDisconnectedAtMs,
    inputEpoch: state.inputEpoch + 1,
    lastActivityAtMs: nowMs,
  });
}

function commandPlayerDisconnect(
  state: RunState,
  playerId: string,
  nowMs: number,
): RunCommandResult {
  const player = playerById(state, playerId);
  if (player === null) return fail(state, "NOT_IN_ROOM");
  if (!player.connected) return ok({ ...state, lastActivityAtMs: nowMs });
  const players = state.players.map((candidate) =>
    candidate.id === playerId
      ? { ...candidate, connected: false, disconnectedAtMs: nowMs }
      : candidate,
  );
  const connectedAfter = connectedPlayers(players);
  const isLobby = state.phase === "lobby";
  const allDisconnectedAtMs =
    !isLobby && connectedAfter.length === 0
      ? (state.allDisconnectedAtMs ?? nowMs)
      : state.allDisconnectedAtMs;
  return ok({
    ...state,
    players,
    hostId: migrateHost(players, state.hostId),
    allDisconnectedAtMs,
    lastActivityAtMs: nowMs,
  });
}

/** Apply one command to the pure run/room state machine. Invalid commands never change state. */
function applyRunCommandCore(
  state: RunState,
  command: RunCommand,
  nowMs: number,
): RunCommandResult {
  if (state.closed || state.expired) return fail(state, "ROOM_NOT_FOUND");
  if (!Number.isFinite(nowMs)) return fail(state, "INVALID_STATE");
  switch (command.type) {
    case "room:join":
      return commandRoomJoin(state, command.playerId, command.name, nowMs);
    case "room:leave":
      return commandRoomLeave(state, command.playerId, nowMs);
    case "lobby:kick":
      return commandLobbyKick(state, command.playerId, command.targetId, nowMs);
    case "game:start":
      return commandGameStart(state, command.playerId, nowMs);
    case "vote:cast":
      return commandVoteCast(state, command.playerId, command.voteId, command.option, nowMs);
    case "map:enter":
      return commandMapEnter(state, command.playerId, nowMs);
    case "run:abandon":
      return commandRunAbandon(state, command.playerId, nowMs);
    case "game:rematch":
      return commandGameRematch(state, command.playerId, nowMs);
    case "game:toLobby":
      return commandGameToLobby(state, command.playerId, nowMs);
    case "player:connect":
      return commandPlayerConnect(state, command.playerId, nowMs);
    case "player:disconnect":
      return commandPlayerDisconnect(state, command.playerId, nowMs);
  }
}

export function applyRunCommand(
  state: RunState,
  command: RunCommand,
  nowMs: number,
): RunCommandResult {
  const result = applyRunCommandCore(state, command, nowMs);
  if (!result.ok) return result;
  return { ok: true, state: { ...result.state, version: state.version + 1 } };
}

/**
 * Advance wall-clock lifecycle rules: deadlines, disconnect/all-disconnect timers,
 * hard run cap, zero-input abandon, and idle/empty room expiry. Pure and idempotent.
 */
function advanceRunClockCore(state: RunState, nowMs: number): RunState {
  if (state.closed || state.expired) return state;
  if (!Number.isFinite(nowMs) || nowMs <= state.lastNowMs) return state;
  let next: RunState = { ...state, lastNowMs: nowMs };

  // Lobby disconnect grace: offline lobby players are removed after 60 s.
  if (next.phase === "lobby") {
    const kept = next.players.filter((player) => {
      if (player.connected || player.disconnectedAtMs === null) return true;
      return nowMs - player.disconnectedAtMs < RUN_CONFIG.lobbyDisconnectGraceMs;
    });
    if (kept.length !== next.players.length) {
      next = {
        ...next,
        players: kept,
        hostId: migrateHost(kept, next.hostId),
        stats: createRunStats(kept),
        emptySinceMs: kept.length === 0 ? (next.emptySinceMs ?? nowMs) : next.emptySinceMs,
      };
    }
  } else if (connectedPlayers(next.players).length === 0) {
    const since = next.allDisconnectedAtMs ?? nowMs;
    if (nowMs - since >= RUN_CONFIG.allDisconnectAbandonMs) {
      return abandonToLobby(next, nowMs);
    }
    if (next.allDisconnectedAtMs === null) next = { ...next, allDisconnectedAtMs: since };
  } else if (next.allDisconnectedAtMs !== null) {
    next = { ...next, allDisconnectedAtMs: null };
  }

  // Deadline-driven map single-option countdown and open votes.
  for (let guard = 0; guard < 4; guard += 1) {
    let changed = false;
    if (
      next.phase === "map" &&
      next.singleOption !== null &&
      nowMs >= next.singleOption.deadlineMs
    ) {
      const nodeId = next.singleOption.nodeId;
      next = enterRoom({ ...next, singleOption: null }, nodeId, nowMs);
      changed = true;
    } else if (
      (next.phase === "map" || next.phase === "reward") &&
      next.vote !== null &&
      !next.vote.resolved
    ) {
      const evaluated = evaluateVote(
        next.vote,
        connectedIds(next),
        next.hostId,
        next.runSeed ?? "",
        nowMs,
      );
      if (evaluated.resolved) {
        next = applyVoteResolution({ ...next, vote: evaluated }, evaluated.resolved.choice, nowMs);
        changed = true;
      } else if (evaluated !== next.vote) {
        next = { ...next, vote: evaluated };
      }
    }
    if (!changed) break;
  }

  // Hard 45-minute run cap.
  if (
    (next.phase === "map" || next.phase === "room" || next.phase === "reward") &&
    next.runStartedAtMs !== null &&
    nowMs - next.runStartedAtMs > RUN_CONFIG.runHardCapMs
  ) {
    let base: RunState = { ...next, vote: null, singleOption: null };
    if (base.currentRoom !== null) {
      const players = syncPlayersFromRoom(base.players, base.currentRoom.roomState);
      base = {
        ...base,
        players,
        stats: mergeRoomStats(base.stats, base.currentRoom.roomState.stats, players),
        currentRoom: null,
      };
    }
    return resultsState(base, "defeat", "time_cap", nowMs);
  }

  // Five minutes with zero accepted player inputs in a live run phase abandons to lobby.
  if (
    (next.phase === "map" || next.phase === "room" || next.phase === "reward") &&
    next.runStartedAtMs !== null &&
    connectedPlayers(next.players).length > 0 &&
    nowMs - next.lastInputAtMs >= RUN_CONFIG.zeroInputAbandonMs
  ) {
    return abandonToLobby(next, nowMs);
  }

  // Idle lobby/results rooms expire after 2 h without activity.
  if (
    (next.phase === "lobby" || next.phase === "results") &&
    nowMs - next.lastActivityAtMs >= RUN_CONFIG.idleRoomExpireMs
  ) {
    return { ...next, expired: true, closed: true };
  }

  // Empty lobby persists 60 s after all-disconnect abandonment then expires.
  if (
    next.phase === "lobby" &&
    next.players.length === 0 &&
    next.emptySinceMs !== null &&
    nowMs - next.emptySinceMs >= RUN_CONFIG.emptyRoomExpireMs
  ) {
    return { ...next, expired: true, closed: true };
  }

  return next;
}

export function advanceRunClock(state: RunState, nowMs: number): RunState {
  const next = advanceRunClockCore(state, nowMs);
  if (next === state) return state;
  return { ...next, version: state.version + 1 };
}

/** Record a player input as accepted activity for the zero-input abandonment cap. */
export function recordRunInputActivity(state: RunState, nowMs: number): RunState {
  return { ...state, lastInputAtMs: nowMs };
}

/**
 * Step the current room by one 20 Hz tick (using the real `stepRoom`), sync run players,
 * accumulate stats, and perform cleared/failed countdown transitions.
 */
export function tickRunRoom(state: RunState, inputs: RoomInputs, nowMs: number): RunTickResult {
  if (state.closed || state.expired || state.phase !== "room" || state.currentRoom === null) {
    return { state, events: [] };
  }
  const connectedActors = new Set(connectedPlayers(state.players).map((player) => player.actorId));
  const filtered = new Map<number, InputFrame>();
  for (const [actorId, frame] of inputs) {
    if (connectedActors.has(actorId)) filtered.set(actorId, frame);
  }
  let next: RunState = state;
  if (filtered.size > 0) next = recordRunInputActivity(next, nowMs);
  next = advanceRunClock(next, nowMs);
  if (next.phase !== "room" || next.currentRoom === null) {
    return { state: next, events: [] };
  }
  const current = next.currentRoom;
  const prevRoom = current.roomState;
  const step = stepRoom(prevRoom, filtered);
  const nextRoom = step.state;
  const players = syncPlayersFromRoom(next.players, nextRoom);
  next = {
    ...next,
    players,
    currentRoom: { ...current, roomState: nextRoom },
  };
  if (prevRoom.phase === "active" && nextRoom.phase === "cleared") {
    if (!next.clearedNodeIds.includes(current.nodeId)) {
      const cleared = [...next.clearedNodeIds, current.nodeId];
      next = { ...next, clearedNodeIds: cleared, roomsCleared: cleared.length };
    }
  }
  if ((nextRoom.phase === "cleared" || nextRoom.phase === "failed") && nextRoom.done) {
    next = finalizeRoomEnd(next, nextRoom, nowMs);
  }
  return {
    state: {
      ...next,
      version: next.version === state.version ? state.version + 1 : next.version + 1,
    },
    events: step.events,
  };
}

export { BOON_IDS } from "../content/boons.js";
export type { RunPlayerState, RunResults, RunStatsBook } from "./results.js";
export type { GeneratedRunRoom } from "./roomSpec.js";
export { generateRunRoomSpec } from "./roomSpec.js";
export type { VoteResolution, VoteResolutionReason, VoteState } from "./votes.js";
export type { PlayerStats, TeamStats };
export { advanceRunClock as advanceRunClockState };
