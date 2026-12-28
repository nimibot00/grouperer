import type { InputFrame, PlayerStats, TeamStats } from "@grouperer/protocol";
import { createEmptyPlayerStats, createEmptyTeamStats } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import type {
  CurrentRoomRuntime,
  LayoutSpec,
  MapNode,
  RoomState,
  RunCommand,
  RunPlayerInit,
  RunState,
} from "../src/index.js";
import {
  AWARD_DEFINITIONS,
  advanceRunClock,
  applyRunCommand,
  BOON_DEFINITIONS,
  computeResults,
  createRoomState,
  createRun,
  generateRunRoomSpec,
  generateRunSeed,
  neutralInput,
  ROOM_CLEARED_TICKS,
  RUN_CONFIG,
  rngForStream,
  stepRoom,
  tickRunRoom,
} from "../src/index.js";

const T0 = 1_000_000;

function playerInits(count = 2): RunPlayerInit[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
  }));
}

function createLobby(count = 2, seed?: string): RunState {
  return createRun({
    roomCode: "ROOM01",
    nowMs: T0,
    players: playerInits(count),
    ...(seed !== undefined ? { seed } : {}),
  });
}

function startRun(count = 2, seed = "K7M2QX"): RunState {
  const lobby = createLobby(count, seed);
  const host = lobby.hostId;
  if (host === null) throw new Error("missing host");
  const result = applyRunCommand(lobby, { type: "game:start", playerId: host }, T0);
  if (!result.ok) throw new Error(`game:start failed: ${result.error.code}`);
  return result.state;
}

function cmd(
  state: RunState,
  command: RunCommand,
  nowMs: number,
): ReturnType<typeof applyRunCommand> {
  return applyRunCommand(state, command, nowMs);
}

function mustOk(state: RunState, command: RunCommand, nowMs: number): RunState {
  const result = cmd(state, command, nowMs);
  if (!result.ok) throw new Error(`${command.type} failed: ${result.error.code}`);
  return result.state;
}

function mustFail(state: RunState, command: RunCommand, nowMs: number, code: string): void {
  const result = cmd(state, command, nowMs);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.error.code).toBe(code);
  }
  expect(result.state).toBe(state);
}

function attackNode(options: MapNode[]): MapNode {
  const node = options.find((candidate) => candidate.type === "attack");
  if (!node) throw new Error("no attack node");
  return node;
}

function castMapVote(
  state: RunState,
  voters: readonly { id: string; option: string }[],
  nowMs: number,
): RunState {
  let next = state;
  for (const voter of voters) {
    if (next.vote === null) {
      if (next.phase !== "map" && next.phase !== "reward") break;
      continue;
    }
    next = mustOk(
      next,
      {
        type: "vote:cast",
        playerId: voter.id,
        voteId: next.vote.id,
        option: voter.option,
      },
      nowMs,
    );
  }
  return next;
}

function buildClearedDoneRoom(nodeId: string, playerIds: readonly number[] = [1]): RoomState {
  const layout: LayoutSpec = {
    archetype: "open",
    halfW: 8,
    halfD: 6,
    staticCircles: [],
    playerSpawns: [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: -2, z: 0 },
      { x: 4, z: 0 },
    ],
    portals: [{ x: 0, z: -3 }],
  };
  let room = createRoomState({
    runSeed: "K7M2QX",
    nodeId,
    roomType: "attack",
    depth: 1,
    layout,
    encounter: { kind: "attack", waves: [{ waveIndex: 0, batches: [] }] },
    players: playerIds.map((id) => ({ id })),
  });
  for (let i = 0; i < 40; i += 1) room = stepRoom(room, new Map()).state;
  room = stepRoom(room, new Map()).state;
  for (let i = 0; i < ROOM_CLEARED_TICKS; i += 1) room = stepRoom(room, new Map()).state;
  if (room.phase !== "cleared" || !room.done) throw new Error("fixture room not cleared/done");
  return room;
}

function withClearedRoomAtNode(state: RunState, nodeId: string): RunState {
  const node = state.map?.nodes.find((candidate) => candidate.id === nodeId);
  if (!node || state.runSeed === null) throw new Error("missing node/map");
  const connectedCount = Math.max(1, state.players.filter((p) => p.connected).length);
  const spec = generateRunRoomSpec(state.runSeed, node, connectedCount);
  const roomState = buildClearedDoneRoom(
    nodeId,
    state.players.map((player) => player.actorId),
  );
  const currentRoom: CurrentRoomRuntime = { nodeId, spec, roomState };
  return {
    ...state,
    phase: "room",
    currentNodeId: nodeId,
    currentRoom,
    vote: null,
    singleOption: null,
    reachableNodeIds: [],
  };
}

function enterAttackRoomForTest(state: RunState, nowMs: number): RunState {
  const vote = state.vote;
  if (vote === null) throw new Error("no map vote");
  const options = vote.options
    .map((id) => state.map?.nodes.find((node) => node.id === id))
    .filter((node): node is MapNode => node !== undefined);
  const choice = attackNode(options);
  const voters = state.players
    .filter((player) => player.connected)
    .map((player) => ({ id: player.id, option: choice.id }));
  return castMapVote(state, voters, nowMs);
}

describe("run engine lobby and start", () => {
  it("creates a lobby with slots, colors, symbols, join order, and earliest connected host", () => {
    const state = createLobby(3);
    expect(state.phase).toBe("lobby");
    expect(state.hostId).toBe("p1");
    expect(
      state.players.map((p) => [p.id, p.slot, p.actorId, p.color, p.symbol, p.joinSeq]),
    ).toEqual([
      ["p1", 0, 1, "teal", "circle", 0],
      ["p2", 1, 2, "coral", "triangle", 1],
      ["p3", 2, 3, "gold", "diamond", 2],
    ]);
    expect(state.players.every((p) => p.hp === 100 && p.maxHp === 100 && p.status === "up")).toBe(
      true,
    );
    expect(state.runSeed).toBeNull();
    expect(state.map).toBeNull();
    expect(state.version).toBe(0);
    expect(() => createLobby(5)).toThrow(RangeError);
  });

  it("validates room:join, capacity, unique names, slot reuse, and run-in-progress guards", () => {
    let state = createRun({ roomCode: "ROOM01", nowMs: T0 });
    expect(state.hostId).toBeNull();
    mustFail(state, { type: "room:join", playerId: "a", name: "  " }, T0, "NAME_INVALID");
    state = mustOk(state, { type: "room:join", playerId: "a", name: "Alice" }, T0);
    expect(state.hostId).toBe("a");
    expect(state.players[0]).toMatchObject({ slot: 0, color: "teal", symbol: "circle" });
    mustFail(state, { type: "room:join", playerId: "b", name: "alice" }, T0, "NAME_TAKEN");
    mustFail(state, { type: "room:join", playerId: "a", name: "Other" }, T0, "ALREADY_IN_ROOM");
    state = mustOk(state, { type: "room:join", playerId: "b", name: "Bob" }, T0 + 1);
    state = mustOk(state, { type: "room:join", playerId: "c", name: "Cara" }, T0 + 2);
    state = mustOk(state, { type: "room:join", playerId: "d", name: "Dan" }, T0 + 3);
    mustFail(state, { type: "room:join", playerId: "e", name: "Eve" }, T0 + 4, "ROOM_FULL");
    // Leave frees slot/name; next join reuses the freed slot.
    state = mustOk(state, { type: "room:leave", playerId: "b" }, T0 + 5);
    state = mustOk(state, { type: "room:join", playerId: "e", name: "Eve" }, T0 + 6);
    expect(state.players.find((p) => p.id === "e")).toMatchObject({
      slot: 1,
      color: "coral",
      symbol: "triangle",
    });
    const started = mustOk(state, { type: "game:start", playerId: "a" }, T0 + 7);
    mustFail(started, { type: "room:join", playerId: "f", name: "Fay" }, T0 + 8, "RUN_IN_PROGRESS");
  });

  it("lobby:kick is host-only and lobby-only and frees membership", () => {
    let state = createLobby(3);
    mustFail(state, { type: "lobby:kick", playerId: "p2", targetId: "p3" }, T0, "NOT_HOST");
    mustFail(state, { type: "lobby:kick", playerId: "p1", targetId: "p1" }, T0, "INVALID_OPTION");
    mustFail(state, { type: "lobby:kick", playerId: "p1", targetId: "nope" }, T0, "NOT_IN_ROOM");
    state = mustOk(state, { type: "lobby:kick", playerId: "p1", targetId: "p2" }, T0 + 1);
    expect(state.players.map((p) => p.id)).toEqual(["p1", "p3"]);
    state = mustOk(state, { type: "game:start", playerId: "p1" }, T0 + 2);
    mustFail(
      state,
      { type: "lobby:kick", playerId: "p1", targetId: "p3" },
      T0 + 3,
      "INVALID_PHASE",
    );
  });

  it("game:start is host-only, prunes offline players, resets run state, and opens the layer-1 map vote", () => {
    let state = createLobby(2, "K7M2QX");
    mustFail(state, { type: "game:start", playerId: "p2" }, T0, "NOT_HOST");
    mustFail(state, { type: "game:toLobby", playerId: "p1" }, T0, "INVALID_PHASE");
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 1);
    const started = mustOk(state, { type: "game:start", playerId: "p1" }, T0 + 2);
    expect(started.phase).toBe("map");
    expect(started.hostId).toBe("p1");
    expect(started.players.map((p) => p.id)).toEqual(["p1"]);
    expect(started.runSeed).toBe("K7M2QX");
    expect(started.runCounter).toBe(1);
    expect(started.runStartedAtMs).toBe(T0 + 2);
    expect(started.vote).toMatchObject({
      id: "map:L1",
      kind: "map",
      options: started.map?.startNodeIds,
      votes: {},
      openedAtMs: T0 + 2,
      deadlineMs: T0 + 2 + RUN_CONFIG.voteDeadlineMs,
    });
    expect(started.reachableNodeIds).toEqual(started.map?.startNodeIds);
    expect(started.singleOption).toBeNull();
    expect(started.clearedNodeIds).toEqual([]);
    expect(started.boons).toEqual({});
    expect(started.results).toBeNull();
  });

  it("generates deterministic valid 6-char run seeds", () => {
    const seedA = generateRunSeed("ROOM01", T0, 1);
    const seedB = generateRunSeed("ROOM01", T0, 1);
    const seedC = generateRunSeed("ROOM01", T0, 2);
    expect(seedA).toBe(seedB);
    expect(seedA).toHaveLength(6);
    expect(seedA).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(seedC).not.toBe(seedA);
    const lobby = createLobby(1);
    const started = mustOk(lobby, { type: "game:start", playerId: "p1" }, T0);
    expect(started.runSeed).toBe(generateRunSeed("ROOM01", T0, 1));
  });
});

describe("phase transition guards", () => {
  it("rejects commands in the wrong phase or from the wrong actor without changing state", () => {
    const lobby = createLobby(2);
    const started = mustOk(lobby, { type: "game:start", playerId: "p1" }, T0 + 1);
    const mapVote = started.vote;
    if (!mapVote) throw new Error("missing map vote");
    const room = enterAttackRoomForTest(started, T0 + 2);
    expect(room.phase).toBe("room");

    // Lobby guards.
    const openVoteMapId = "map:L1";
    for (const [command, code] of [
      [{ type: "map:enter", playerId: "p1" }, "INVALID_PHASE"],
      [{ type: "vote:cast", playerId: "p1", voteId: openVoteMapId, option: "x" }, "INVALID_PHASE"],
      [{ type: "run:abandon", playerId: "p1" }, "INVALID_PHASE"],
      [{ type: "game:rematch", playerId: "p1" }, "INVALID_PHASE"],
      [{ type: "game:toLobby", playerId: "p1" }, "INVALID_PHASE"],
    ] as const) {
      mustFail(lobby, command as RunCommand, T0, code);
    }
    mustFail(lobby, { type: "room:leave", playerId: "nope" }, T0, "NOT_IN_ROOM");

    // Map guards.
    mustFail(
      mapVote === null ? lobby : started,
      { type: "game:start", playerId: "p1" },
      T0 + 2,
      "INVALID_PHASE",
    );
    mustFail(started, { type: "run:abandon", playerId: "p2" }, T0 + 2, "NOT_HOST");
    mustFail(started, { type: "game:rematch", playerId: "p1" }, T0 + 2, "INVALID_PHASE");
    mustFail(started, { type: "game:toLobby", playerId: "p1" }, T0 + 2, "INVALID_PHASE");
    mustFail(started, { type: "room:leave", playerId: "p1" }, T0 + 2, "INVALID_PHASE");
    mustFail(
      started,
      { type: "lobby:kick", playerId: "p1", targetId: "p2" },
      T0 + 2,
      "INVALID_PHASE",
    );
    mustFail(started, { type: "map:enter", playerId: "p1" }, T0 + 2, "INVALID_STATE");
    mustFail(
      started,
      { type: "vote:cast", playerId: "p1", voteId: mapVote.id, option: "bad" },
      T0 + 2,
      "INVALID_OPTION",
    );
    mustFail(
      started,
      { type: "vote:cast", playerId: "p2", voteId: "wrong", option: mapVote.options[0] ?? "x" },
      T0 + 2,
      "INVALID_STATE",
    );

    // Room guards.
    mustFail(room, { type: "game:start", playerId: "p1" }, T0 + 3, "INVALID_PHASE");
    mustFail(
      room,
      { type: "vote:cast", playerId: "p1", voteId: mapVote.id, option: "x" },
      T0 + 3,
      "VOTE_CLOSED",
    );
    mustFail(room, { type: "game:rematch", playerId: "p1" }, T0 + 3, "INVALID_PHASE");
    mustFail(room, { type: "game:toLobby", playerId: "p1" }, T0 + 3, "INVALID_PHASE");
    mustFail(room, { type: "run:abandon", playerId: "p2" }, T0 + 3, "NOT_HOST");
    mustFail(room, { type: "map:enter", playerId: "p1" }, T0 + 3, "INVALID_PHASE");
    mustFail(room, { type: "room:leave", playerId: "p1" }, T0 + 3, "INVALID_PHASE");
  });

  it("guards reward and results phases", () => {
    let state = startRun(1);
    const vote = state.vote;
    if (!vote) throw new Error("missing map vote");
    state = enterAttackRoomForTest(state, T0 + 10);
    const nodeId = state.currentNodeId;
    if (!nodeId) throw new Error("missing node id");
    state = withClearedRoomAtNode(state, nodeId);
    const rewardResult = tickRunRoom(state, new Map(), T0 + 20);
    state = rewardResult.state;
    expect(state.phase).toBe("reward");
    expect(state.vote?.kind).toBe("reward");
    expect(state.vote?.id).toBe(`reward:${nodeId}`);
    expect(state.vote?.options).toHaveLength(3);
    // Reward guards.
    mustFail(state, { type: "game:start", playerId: "p1" }, T0 + 21, "INVALID_PHASE");
    mustFail(state, { type: "map:enter", playerId: "p1" }, T0 + 21, "INVALID_PHASE");
    mustFail(state, { type: "room:leave", playerId: "p1" }, T0 + 21, "INVALID_PHASE");
    mustFail(state, { type: "game:rematch", playerId: "p1" }, T0 + 21, "INVALID_PHASE");
    // Resolve reward -> map.
    const choice = state.vote?.options[0];
    if (choice === undefined) throw new Error("missing reward choice");
    const rewardVoteId = state.vote?.id;
    if (!rewardVoteId) throw new Error("missing reward vote id");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: rewardVoteId, option: choice },
      T0 + 22,
    );
    expect(state.phase).toBe("map");
    expect(state.boons[choice as keyof typeof state.boons]).toBe(1);
    mustFail(
      state,
      { type: "vote:cast", playerId: "p1", voteId: rewardVoteId, option: choice },
      T0 + 23,
      "VOTE_CLOSED",
    );

    // Boss victory fixture -> results guards.
    const bossNodeId = state.map?.bossNodeId;
    if (!bossNodeId) throw new Error("missing boss node");
    let bossState = withClearedRoomAtNode(state, bossNodeId);
    bossState = tickRunRoom(bossState, new Map(), T0 + 30).state;
    expect(bossState.phase).toBe("results");
    expect(bossState.results).toMatchObject({
      outcome: "victory",
      reason: "boss_defeated",
      seed: "K7M2QX",
    });
    expect(bossState.vote).toBeNull();
    mustFail(bossState, { type: "game:start", playerId: "p1" }, T0 + 31, "INVALID_PHASE");
    mustFail(
      bossState,
      { type: "vote:cast", playerId: "p1", voteId: "x", option: "y" },
      T0 + 31,
      "INVALID_PHASE",
    );
    mustFail(bossState, { type: "run:abandon", playerId: "p1" }, T0 + 31, "INVALID_PHASE");
    mustFail(bossState, { type: "map:enter", playerId: "p1" }, T0 + 31, "INVALID_PHASE");
  });
});

describe("map and reward votes", () => {
  it("resolves solo votes immediately and enters the chosen room", () => {
    const started = startRun(1);
    const vote = started.vote;
    if (!vote) throw new Error("missing vote");
    const choice = vote.options[0];
    if (!choice) throw new Error("missing option");
    const next = mustOk(
      started,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: choice },
      T0 + 10,
    );
    expect(next.phase).toBe("room");
    expect(next.currentNodeId).toBe(choice);
    expect(next.vote).toBeNull();
    expect(next.closedVoteIds).toContain(vote.id);
    expect(next.currentRoom?.roomState.roomType).toBe(next.currentRoom?.spec.roomType);
    expect(next.currentRoom?.roomState.players).toHaveLength(1);
  });

  it("early-locks on a strict majority (2/3) and not on exactly half (2/4)", () => {
    let state = startRun(3);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    expect(state.phase).toBe("map");
    expect(state.vote?.resolved).toBeUndefined();
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: a },
      T0 + 11,
    );
    expect(state.phase).toBe("room");
    expect(state.currentNodeId).toBe(a);
    expect(state.closedVoteIds).toContain(vote.id);

    let four = startRun(4);
    const fourVote = four.vote;
    if (!fourVote) throw new Error("missing vote");
    four = mustOk(
      four,
      { type: "vote:cast", playerId: "p1", voteId: fourVote.id, option: a },
      T0 + 10,
    );
    four = mustOk(
      four,
      { type: "vote:cast", playerId: "p2", voteId: fourVote.id, option: a },
      T0 + 11,
    );
    expect(four.phase).toBe("map");
    expect(four.vote?.resolved).toBeUndefined();
    four = mustOk(
      four,
      { type: "vote:cast", playerId: "p3", voteId: fourVote.id, option: a },
      T0 + 12,
    );
    expect(four.phase).toBe("room");
  });

  it("all-voted chooses plurality and host tiebreak; disconnected votes remain counted", () => {
    // All voted 2-0 -> all_voted.
    let state = startRun(2);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    // Disconnect p1: earlier vote stays visible/counted, p2 is now the sole connected voter.
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, T0 + 11);
    expect(state.hostId).toBe("p2");
    expect(state.vote?.votes).toEqual({ p1: a });
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: a },
      T0 + 12,
    );
    expect(state.phase).toBe("room");
    expect(state.currentNodeId).toBe(a);

    // All-voted tie -> current host's recorded vote decides (host_tiebreak).
    let tie = startRun(2);
    const tieVote = tie.vote;
    if (!tieVote) throw new Error("missing vote");
    const [t0, t1] = tieVote.options;
    if (!t0 || !t1) throw new Error("need options");
    tie = mustOk(
      tie,
      { type: "vote:cast", playerId: "p1", voteId: tieVote.id, option: t0 },
      T0 + 10,
    );
    tie = mustOk(
      tie,
      { type: "vote:cast", playerId: "p2", voteId: tieVote.id, option: t1 },
      T0 + 11,
    );
    expect(tie.phase).toBe("room");
    expect(tie.currentNodeId).toBe(t0); // host p1's vote
  });

  it("host disconnect changes the tiebreak to the new host's vote or seeded pick", () => {
    let state = startRun(4);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: b },
      T0 + 11,
    );
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p4", voteId: vote.id, option: b },
      T0 + 12,
    );
    // p3 hasn't voted; no resolution yet.
    expect(state.phase).toBe("map");
    // Current host p1 disconnects -> p2 becomes host; p1's vote a remains counted.
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, T0 + 13);
    expect(state.hostId).toBe("p2");
    // p3 votes a -> all connected (p2,p3,p4) voted; votes tie 2-2; new host p2 voted b -> host_tiebreak b.
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p3", voteId: vote.id, option: a },
      T0 + 14,
    );
    expect(state.phase).toBe("room");
    expect(state.currentNodeId).toBe(b);

    // Host has no vote among tied options at deadline -> seeded tiebreak.
    let seeded = startRun(3);
    const seededVote = seeded.vote;
    if (!seededVote) throw new Error("missing vote");
    const [s0, s1] = seededVote.options;
    if (!s0 || !s1) throw new Error("need options");
    seeded = mustOk(
      seeded,
      { type: "vote:cast", playerId: "p2", voteId: seededVote.id, option: s0 },
      T0 + 10,
    );
    seeded = mustOk(
      seeded,
      { type: "vote:cast", playerId: "p3", voteId: seededVote.id, option: s1 },
      T0 + 11,
    );
    seeded = advanceRunClock(seeded, T0 + 10 + RUN_CONFIG.voteDeadlineMs);
    expect(seeded.phase).toBe("room");
    const expected = rngForStream(seeded.runSeed ?? "", `tie:${seededVote.id}`).pick([s0, s1]);
    expect(seeded.currentNodeId).toBe(expected);
    expect(seeded.closedVoteIds).toContain(seededVote.id);
  });

  it("resolves plurality at the deadline and no-votes via the seeded stream", () => {
    let state = startRun(4);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: b },
      T0 + 11,
    );
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p3", voteId: vote.id, option: b },
      T0 + 12,
    );
    expect(state.phase).toBe("map");
    state = advanceRunClock(state, T0 + 10 + RUN_CONFIG.voteDeadlineMs);
    expect(state.phase).toBe("room");
    expect(state.currentNodeId).toBe(b);

    let none = startRun(2);
    const noneVote = none.vote;
    if (!noneVote) throw new Error("missing vote");
    none = advanceRunClock(none, T0 + 10 + RUN_CONFIG.voteDeadlineMs);
    expect(none.phase).toBe("room");
    const expected = rngForStream(none.runSeed ?? "", `tie:${noneVote.id}`).pick([
      ...noneVote.options,
    ]);
    expect(none.currentNodeId).toBe(expected);
    expect(none.closedVoteIds).toContain(noneVote.id);
  });

  it("supports vote changes and rejects closed or disconnected votes", () => {
    let state = startRun(2);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: b },
      T0 + 11,
    );
    expect(state.vote?.votes.p1).toBe(b);
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 12);
    mustFail(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: a },
      T0 + 13,
      "NOT_IN_ROOM",
    );
    // p1 remains sole connected and has voted -> all connected voted, resolves immediately.
    const resolved = advanceRunClock(state, T0 + 14);
    // Vote was already all-voted once p2 disconnected? evaluate happens on events; cast p1 already
    // happened before disconnect; deadline timer resolves by all-voted rule at next clock advance.
    expect(resolved.phase).toBe("room");
    expect(resolved.currentNodeId).toBe(b);
    mustFail(
      resolved,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 15,
      "VOTE_CLOSED",
    );
  });

  it("reconnected players can change votes while a vote is open", () => {
    let state = startRun(2);
    const vote = state.vote;
    if (!vote) throw new Error("missing vote");
    const [a, b] = vote.options;
    if (!a || !b) throw new Error("need options");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p1", voteId: vote.id, option: a },
      T0 + 10,
    );
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 11);
    state = mustOk(state, { type: "player:connect", playerId: "p2" }, T0 + 12);
    expect(state.hostId).toBe("p1");
    state = mustOk(
      state,
      { type: "vote:cast", playerId: "p2", voteId: vote.id, option: b },
      T0 + 13,
    );
    expect(state.phase).toBe("room");
    // Tie a/b resolved by current host p1's recorded vote a.
    expect(state.currentNodeId).toBe(a);
  });

  it("applies Hearty Stew immediately on reward resolution and recomputes room modifiers on next room", () => {
    // Find a seed/reward choice where Hearty Stew is offered by choosing reward fixture via a
    // generated offer, then verify HP/maxHp when it resolves.
    let state = startRun(2);
    const attackVote = state.vote;
    if (!attackVote) throw new Error("missing vote");
    const choiceNode = attackNode(
      attackVote.options
        .map((id) => state.map?.nodes.find((n) => n.id === id))
        .filter((n): n is MapNode => n !== undefined),
    );
    state = castMapVote(
      state,
      state.players.filter((p) => p.connected).map((p) => ({ id: p.id, option: choiceNode.id })),
      T0 + 10,
    );
    expect(state.phase).toBe("room");
    const nodeId = state.currentNodeId;
    if (!nodeId) throw new Error("missing node");
    // Before clear: damage one player and make sure clear recovery/persisted HP work.
    state = {
      ...state,
      players: state.players.map((p) =>
        p.id === "p1" ? { ...p, hp: 50, maxHp: 100 } : { ...p, hp: 75, maxHp: 100 },
      ),
    };
    state = withClearedRoomAtNode(state, nodeId);
    const reward = tickRunRoom(state, new Map(), T0 + 20).state;
    expect(reward.phase).toBe("reward");
    const rewardVote = reward.vote;
    if (!rewardVote) throw new Error("missing reward vote");
    // Pick whichever offered boon is present; for the Hearty Stew behavior test we construct an
    // open reward vote containing hearty_stew if it is not naturally offered.
    const heartyState: RunState = {
      ...reward,
      vote: {
        ...rewardVote,
        options: ["hearty_stew", ...rewardVote.options.filter((o) => o !== "hearty_stew")].slice(
          0,
          3,
        ),
      },
    };
    // Reset HP to a value where +20 heal is observable.
    const wounded: RunState = {
      ...heartyState,
      players: heartyState.players.map((p) => ({ ...p, hp: 50, maxHp: 100 })),
    };
    const voteId = wounded.vote?.id;
    if (!voteId) throw new Error("missing vote id");
    const after = castMapVote(
      wounded,
      wounded.players.filter((p) => p.connected).map((p) => ({ id: p.id, option: "hearty_stew" })),
      T0 + 25,
    );
    expect(after.phase).toBe("map");
    expect(after.boons.hearty_stew).toBe(1);
    expect(after.players.every((p) => p.maxHp === 120 && p.hp === 70)).toBe(true);
    expect(after.vote?.kind).toBe("map");
    expect(after.vote?.id).toBe("map:L2");
  });

  it("after layer 4 elite clears, offer has a non-common, reward -> single-option boss countdown -> auto enter or host skip", () => {
    let state = startRun(1);
    // Enter an elite node directly via a map phase fixture.
    const eliteNodeId = state.map?.eliteNodeIds[0];
    if (!eliteNodeId) throw new Error("missing elite node");
    const eliteNode = state.map?.nodes.find((n) => n.id === eliteNodeId);
    if (!eliteNode) throw new Error("missing elite node data");
    state = {
      ...state,
      phase: "map",
      vote: null,
      singleOption: null,
      currentNodeId: state.map?.nodes.find((n) => n.layer === 4)?.id ?? null,
    };
    state = withClearedRoomAtNode(state, eliteNodeId);
    const reward = tickRunRoom(state, new Map(), T0 + 20).state;
    expect(reward.phase).toBe("reward");
    expect(reward.vote?.id).toBe(`reward:${eliteNodeId}`);
    const offer = reward.vote?.options ?? [];
    expect(offer).toHaveLength(3);
    expect(
      offer.some(
        (id) =>
          BOON_DEFINITIONS[id as keyof typeof BOON_DEFINITIONS]?.rarity === "rare" ||
          BOON_DEFINITIONS[id as keyof typeof BOON_DEFINITIONS]?.rarity === "cursed",
      ),
    ).toBe(true);
    const choice = offer[0];
    if (!choice) throw new Error("missing choice");
    const rewardVoteId = reward.vote?.id;
    if (!rewardVoteId) throw new Error("missing vote id");
    state = mustOk(
      reward,
      { type: "vote:cast", playerId: "p1", voteId: rewardVoteId, option: choice },
      T0 + 25,
    );
    expect(state.phase).toBe("map");
    expect(state.vote).toBeNull();
    expect(state.singleOption).toMatchObject({
      nodeId: state.map?.bossNodeId,
      deadlineMs: T0 + 25 + RUN_CONFIG.singleOptionCountdownMs,
    });
    mustFail(
      state,
      { type: "vote:cast", playerId: "p1", voteId: "map:L6", option: "x" },
      T0 + 26,
      "NOTHING_TO_DO",
    );
    // Host skip enters the boss room.
    const skipped = mustOk(state, { type: "map:enter", playerId: "p1" }, T0 + 26);
    expect(skipped.phase).toBe("room");
    expect(skipped.currentNodeId).toBe(state.map?.bossNodeId);

    // Countdown expiry auto-enters after 3 s, not before.
    const before = advanceRunClock(state, T0 + 25 + RUN_CONFIG.singleOptionCountdownMs - 1);
    expect(before.phase).toBe("map");
    const after = advanceRunClock(state, T0 + 25 + RUN_CONFIG.singleOptionCountdownMs);
    expect(after.phase).toBe("room");
    expect(after.currentNodeId).toBe(state.map?.bossNodeId);
  });
});

describe("run results, rematch, lobby, abandon, and caps", () => {
  it("computes results with stats from cleared rooms, awards, boons, and boss results bypass reward", () => {
    let state = startRun(2);
    const attackChoice = attackNode(
      (state.vote?.options ?? [])
        .map((id) => state.map?.nodes.find((n) => n.id === id))
        .filter((n): n is MapNode => n !== undefined),
    );
    state = castMapVote(
      state,
      state.players.filter((p) => p.connected).map((p) => ({ id: p.id, option: attackChoice.id })),
      T0 + 10,
    );
    const bossNodeId = state.map?.bossNodeId;
    if (!bossNodeId) throw new Error("missing boss");
    // Replace room with a cleared boss-state fixture and custom stats for award coverage.
    let bossFixture = withClearedRoomAtNode(state, bossNodeId);
    const current = bossFixture.currentRoom;
    if (!current) throw new Error("missing current room");
    const p1Stats: PlayerStats = {
      ...createEmptyPlayerStats(),
      kills: 8,
      damageDealt: 120,
      revives: 1,
      pinballHits: 3,
      friendlyBumps: 2,
      wallBonks: 0,
      stationaryDamageBlocked: 4,
      downs: 1,
    };
    const p2Stats: PlayerStats = {
      ...createEmptyPlayerStats(),
      kills: 2,
      damageDealt: 30,
      revives: 2,
      pinballHits: 3,
      friendlyBumps: 0,
      wallBonks: 0,
      stationaryDamageBlocked: 9,
      downs: 0,
    };
    const teamStats: TeamStats = {
      ...createEmptyTeamStats(),
      kills: 10,
      revives: 3,
      downs: 1,
      pinballHits: 6,
      friendlyBumps: 2,
      wallBonks: 0,
      hearthDamageTaken: 0,
      shoveLaunches: 2,
    };
    bossFixture = {
      ...bossFixture,
      boons: { sharp_wick: 2 },
      currentRoom: {
        ...current,
        roomState: {
          ...current.roomState,
          stats: {
            players: { 1: p1Stats, 2: p2Stats },
            team: teamStats,
          },
        },
      },
    };
    const result = tickRunRoom(bossFixture, new Map(), T0 + 50).state;
    expect(result.phase).toBe("results");
    expect(result.vote).toBeNull();
    const results = result.results;
    if (!results) throw new Error("missing results");
    expect(results).toMatchObject({
      outcome: "victory",
      reason: "boss_defeated",
      seed: "K7M2QX",
      boons: [{ id: "sharp_wick", tier: 2 }],
    });
    expect(results.team).toEqual(teamStats);
    expect(results.roomsCleared).toBe(result.clearedNodeIds.length);
    expect(results.players).toHaveLength(2);
    const p1 = results.players.find((p) => p.playerId === "p1");
    const p2 = results.players.find((p) => p.playerId === "p2");
    expect(p1?.stats).toEqual(p1Stats);
    expect(p2?.stats).toEqual(p2Stats);
    // tie pinballHits 3/3 -> lowest actorId (p1); revives p2; friendlyBumps p1; Doorstop p2.
    expect(p1?.awards.map((a) => a.id)).toEqual(["pinball_wizard", "trip_hazard"]);
    expect(p2?.awards.map((a) => a.id)).toEqual(["doorstop_of_the_year", "best_supporting_actor"]);
    expect(p1?.awards[0]).toEqual({
      id: "pinball_wizard",
      title: "Pinball Wizard",
      quip: "Turned enemies into projectiles.",
    });
    // All five award titles are at most one instance each.
    const awardIds = results.players.flatMap((p) => p.awards.map((a) => a.id));
    expect(new Set(awardIds).size).toBe(awardIds.length);
    expect(awardIds.every((id) => AWARD_DEFINITIONS.some((def) => def.id === id))).toBe(true);
  });

  it("results has no awards when all stats are zero and computes awards deterministically", () => {
    const p1 = {
      id: "p1",
      name: "P1",
      slot: 0,
      actorId: 1,
      color: "teal",
      symbol: "circle",
      joinSeq: 0,
      connected: true,
      disconnectedAtMs: null,
      hp: 100,
      maxHp: 100,
      status: "up",
    } as const;
    const p2 = {
      ...p1,
      id: "p2",
      name: "P2",
      slot: 1,
      actorId: 2,
      color: "coral",
      symbol: "triangle",
      joinSeq: 1,
    } as const;
    const zeroStats: Record<string, PlayerStats> = {
      p1: createEmptyPlayerStats(),
      p2: createEmptyPlayerStats(),
    };
    const results = computeResults({
      outcome: "defeat",
      reason: "wipe",
      durationMs: 1234,
      roomsCleared: 1,
      seed: "K7M2QX",
      boons: [],
      stats: { players: zeroStats, team: createEmptyTeamStats() },
      players: [p1, p2],
    });
    expect(results.players.every((p) => p.awards.length === 0)).toBe(true);
    expect(results.durationMs).toBe(1234);
  });

  it("fails to results after the failed countdown with wipe/hearth reasons", () => {
    let state = startRun(1);
    state = enterAttackRoomForTest(state, T0 + 10);
    const current = state.currentRoom;
    if (!current) throw new Error("missing room");
    const layout: LayoutSpec = {
      archetype: "open",
      halfW: 8,
      halfD: 6,
      staticCircles: [],
      playerSpawns: [{ x: 0, z: 0 }],
      portals: [{ x: 0, z: -3 }],
    };
    const failedRoom = createRoomState({
      runSeed: "K7M2QX",
      nodeId: current.nodeId,
      roomType: "attack",
      depth: 1,
      layout,
      encounter: { kind: "attack", waves: [{ waveIndex: 0, batches: [] }] },
      players: [{ id: 1, status: "downed", hp: 0 }],
    });
    // Step through intro + active failure to get a failed(not done) room state.
    let room = failedRoom;
    for (let i = 0; i < 40; i += 1) room = stepRoom(room, new Map()).state;
    room = stepRoom(room, new Map()).state;
    expect(room.phase).toBe("failed");
    let run: RunState = { ...state, currentRoom: { ...current, roomState: room } };
    for (let i = 0; i < 23; i += 1) {
      run = tickRunRoom(run, new Map(), T0 + 20 + i).state;
      expect(run.phase).toBe("room");
      expect(run.currentRoom?.roomState.phase).toBe("failed");
    }
    run = tickRunRoom(run, new Map(), T0 + 50).state;
    expect(run.phase).toBe("results");
    expect(run.results?.outcome).toBe("defeat");
    expect(run.results?.reason).toBe("wipe");
  });

  it("hard 45-minute cap ends the run with defeat/time_cap and preserves partial stats", () => {
    let state = startRun(2);
    const chooseNode = attackNode(
      (state.vote?.options ?? [])
        .map((id) => state.map?.nodes.find((n) => n.id === id))
        .filter((n): n is MapNode => n !== undefined),
    );
    state = castMapVote(
      state,
      state.players.filter((p) => p.connected).map((p) => ({ id: p.id, option: chooseNode.id })),
      T0 + 10,
    );
    state = {
      ...state,
      lastInputAtMs: T0 + RUN_CONFIG.runHardCapMs - 1000,
    };
    state = advanceRunClock(state, T0 + RUN_CONFIG.runHardCapMs);
    expect(state.phase).toBe("room");
    state = advanceRunClock(state, T0 + RUN_CONFIG.runHardCapMs + 1);
    expect(state.phase).toBe("results");
    expect(state.results).toMatchObject({ outcome: "defeat", reason: "time_cap" });
    expect(state.results?.durationMs).toBe(RUN_CONFIG.runHardCapMs + 1);
    expect(state.results?.roomsCleared).toBe(0);
  });

  it("rematch and toLobby are host-only results actions that drop offline players and reset run state", () => {
    let state = startRun(2);
    // Build results via boss fixture.
    const bossNodeId = state.map?.bossNodeId;
    if (!bossNodeId) throw new Error("missing boss");
    state = withClearedRoomAtNode(state, bossNodeId);
    state = tickRunRoom(state, new Map(), T0 + 20).state;
    expect(state.phase).toBe("results");
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 21);
    expect(state.players).toHaveLength(2);
    mustFail(state, { type: "game:rematch", playerId: "p2" }, T0 + 22, "NOT_HOST");
    mustFail(state, { type: "game:toLobby", playerId: "p2" }, T0 + 22, "NOT_HOST");
    const rematch = mustOk(state, { type: "game:rematch", playerId: "p1" }, T0 + 23);
    expect(rematch.phase).toBe("map");
    expect(rematch.players.map((p) => p.id)).toEqual(["p1"]);
    expect(rematch.runSeed).not.toBe(state.runSeed);
    expect(rematch.results).toBeNull();
    expect(rematch.boons).toEqual({});
    expect(rematch.clearedNodeIds).toEqual([]);
    expect(rematch.vote?.id).toBe("map:L1");
    expect(rematch.players[0]).toMatchObject({ hp: 100, maxHp: 100, status: "up" });
    expect(rematch.stats.team.kills).toBe(0);

    const toLobby = mustOk(state, { type: "game:toLobby", playerId: "p1" }, T0 + 24);
    expect(toLobby.phase).toBe("lobby");
    expect(toLobby.players.map((p) => p.id)).toEqual(["p1"]);
    expect(toLobby.runSeed).toBeNull();
    expect(toLobby.map).toBeNull();
    expect(toLobby.results).toBeNull();
    expect(toLobby.hostId).toBe("p1");
  });

  it("host run:abandon discards run state, keeps connected players in lobby, drops offline players", () => {
    let state = startRun(3);
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 10);
    mustFail(state, { type: "run:abandon", playerId: "p3" }, T0 + 11, "NOT_HOST");
    const lobby = mustOk(state, { type: "run:abandon", playerId: "p1" }, T0 + 12);
    expect(lobby.phase).toBe("lobby");
    expect(lobby.players.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(lobby.hostId).toBe("p1");
    expect(lobby.runSeed).toBeNull();
    expect(lobby.map).toBeNull();
    expect(lobby.results).toBeNull();
    expect(lobby.boons).toEqual({});
    expect(lobby.clearedNodeIds).toEqual([]);
    expect(lobby.vote).toBeNull();
    expect(lobby.singleOption).toBeNull();
    expect(lobby.currentRoom).toBeNull();
    mustFail(lobby, { type: "run:abandon", playerId: "p1" }, T0 + 13, "INVALID_PHASE");

    // Also allowed during reward phase (map/room/reward run phases).
    let rewardRun = startRun(1);
    rewardRun = enterAttackRoomForTest(rewardRun, T0 + 10);
    const nodeId = rewardRun.currentNodeId;
    if (!nodeId) throw new Error("missing node");
    rewardRun = withClearedRoomAtNode(rewardRun, nodeId);
    rewardRun = tickRunRoom(rewardRun, new Map(), T0 + 20).state;
    expect(rewardRun.phase).toBe("reward");
    const abandonedReward = mustOk(rewardRun, { type: "run:abandon", playerId: "p1" }, T0 + 21);
    expect(abandonedReward.phase).toBe("lobby");
    expect(abandonedReward.players.map((p) => p.id)).toEqual(["p1"]);
    expect(abandonedReward.results).toBeNull();
  });

  it("uses C3 caps and fixed award definitions", () => {
    expect(RUN_CONFIG).toMatchObject({
      voteDeadlineMs: 20_000,
      singleOptionCountdownMs: 3_000,
      lobbyDisconnectGraceMs: 60_000,
      allDisconnectAbandonMs: 20_000,
      zeroInputAbandonMs: 300_000,
      idleRoomExpireMs: 2 * 60 * 60 * 1000,
      runHardCapMs: 45 * 60 * 1000,
      maxPlayers: 4,
    });
    expect(AWARD_DEFINITIONS).toEqual([
      {
        id: "doorstop_of_the_year",
        title: "Doorstop of the Year",
        quip: "Held the line without moving an inch.",
        stat: "stationaryDamageBlocked",
      },
      {
        id: "pinball_wizard",
        title: "Pinball Wizard",
        quip: "Turned enemies into projectiles.",
        stat: "pinballHits",
      },
      {
        id: "best_supporting_actor",
        title: "Best Supporting Actor",
        quip: "First on the scene with a helping hand.",
        stat: "revives",
      },
      {
        id: "wall_inspector",
        title: "Wall Inspector",
        quip: "Bonk.",
        stat: "wallBonks",
      },
      {
        id: "trip_hazard",
        title: "Trip Hazard",
        quip: "Bumped friends with exceptional commitment.",
        stat: "friendlyBumps",
      },
    ]);
  });
});

describe("disconnects, migration, abandonment timers, and idle expiry", () => {
  it("migrates host on disconnect and never gives host back to the original host on reconnect", () => {
    let state = startRun(3);
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, T0 + 10);
    expect(state.hostId).toBe("p2");
    state = mustOk(state, { type: "player:connect", playerId: "p1" }, T0 + 11);
    expect(state.hostId).toBe("p2");
    expect(state.players.find((p) => p.id === "p1")?.connected).toBe(true);
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 12);
    expect(state.hostId).toBe("p1");
  });

  it("lobby disconnect grace is 60 s; reconnect cancels removal and host migrates immediately", () => {
    let state = createLobby(2);
    let now = T0;
    now += 10;
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, now);
    expect(state.hostId).toBe("p2");
    expect(state.players.find((p) => p.id === "p1")?.connected).toBe(false);
    now += RUN_CONFIG.lobbyDisconnectGraceMs - 1;
    state = advanceRunClock(state, now);
    expect(state.players.map((p) => p.id)).toEqual(["p1", "p2"]);
    now += 20;
    state = mustOk(state, { type: "player:connect", playerId: "p1" }, now);
    expect(state.hostId).toBe("p2");
    now += 10;
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, now);
    now = now + RUN_CONFIG.lobbyDisconnectGraceMs;
    state = advanceRunClock(state, now);
    expect(state.players.map((p) => p.id)).toEqual(["p2"]);
    now += 10;
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, now);
    now += RUN_CONFIG.lobbyDisconnectGraceMs;
    state = advanceRunClock(state, now);
    expect(state.players).toEqual([]);
    expect(state.hostId).toBeNull();
    expect(state.phase).toBe("lobby");
    expect(state.closed).toBe(false);
    now += RUN_CONFIG.emptyRoomExpireMs;
    state = advanceRunClock(state, now);
    expect(state.expired).toBe(true);
    expect(state.closed).toBe(true);
    mustFail(state, { type: "room:join", playerId: "x", name: "X" }, now + 1, "ROOM_NOT_FOUND");
  });

  it("all-disconnect abandonment waits 20 s, cancels on reconnect, and clears to lobby on expiry", () => {
    let state = startRun(2);
    state = enterAttackRoomForTest(state, T0 + 10);
    state = mustOk(state, { type: "player:disconnect", playerId: "p1" }, T0 + 20);
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 21);
    expect(state.allDisconnectedAtMs).toBe(T0 + 21);
    expect(state.hostId).toBeNull();
    state = advanceRunClock(state, T0 + 21 + RUN_CONFIG.allDisconnectAbandonMs - 1);
    expect(state.phase).toBe("room");
    state = mustOk(state, { type: "player:connect", playerId: "p2" }, T0 + 22);
    expect(state.allDisconnectedAtMs).toBeNull();
    expect(state.hostId).toBe("p2");
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, T0 + 30);
    state = advanceRunClock(state, T0 + 30 + RUN_CONFIG.allDisconnectAbandonMs);
    expect(state.phase).toBe("lobby");
    expect(state.players).toEqual([]);
    expect(state.runSeed).toBeNull();
    expect(state.map).toBeNull();
    expect(state.results).toBeNull();
    expect(state.allDisconnectedAtMs).toBeNull();
  });

  it("zero-input abandonment triggers after 5 min without accepted input and resets on input", () => {
    let state = startRun(1);
    state = enterAttackRoomForTest(state, T0 + 10);
    expect(state.phase).toBe("room");
    const roomEnteredAt = T0 + 10;
    // 4 min later send a neutral input via tickRunRoom: resets the timer.
    state = tickRunRoom(state, new Map([[1, neutralInput(0)]]), roomEnteredAt + 240_000).state;
    state = advanceRunClock(state, roomEnteredAt + 240_000 + RUN_CONFIG.zeroInputAbandonMs - 1);
    expect(state.phase).toBe("room");
    state = advanceRunClock(state, roomEnteredAt + 240_000 + RUN_CONFIG.zeroInputAbandonMs);
    expect(state.phase).toBe("lobby");
    expect(state.players.map((p) => p.id)).toEqual(["p1"]);
    expect(state.runSeed).toBeNull();
    expect(state.results).toBeNull();
  });

  it("idle lobby and results rooms expire after 2 h; results all-disconnect abandons after 20 s", () => {
    let lobby = createLobby(2);
    lobby = advanceRunClock(lobby, T0 + RUN_CONFIG.idleRoomExpireMs - 1);
    expect(lobby.expired).toBe(false);
    lobby = advanceRunClock(lobby, T0 + RUN_CONFIG.idleRoomExpireMs);
    expect(lobby.expired).toBe(true);
    expect(lobby.closed).toBe(true);

    let resultsRun = startRun(1);
    const bossNodeId = resultsRun.map?.bossNodeId;
    if (!bossNodeId) throw new Error("missing boss");
    resultsRun = withClearedRoomAtNode(resultsRun, bossNodeId);
    resultsRun = tickRunRoom(resultsRun, new Map(), T0 + 20).state;
    expect(resultsRun.phase).toBe("results");
    const resultsAt = T0 + 20;
    const expiredResults = advanceRunClock(resultsRun, resultsAt + RUN_CONFIG.idleRoomExpireMs);
    expect(expiredResults.expired).toBe(true);

    let disconnected = resultsRun;
    let now = resultsAt + 100;
    disconnected = mustOk(disconnected, { type: "player:disconnect", playerId: "p1" }, now);
    expect(disconnected.allDisconnectedAtMs).toBe(now);
    now += RUN_CONFIG.allDisconnectAbandonMs;
    disconnected = advanceRunClock(disconnected, now);
    expect(disconnected.phase).toBe("lobby");
    expect(disconnected.results).toBeNull();
  });

  it("preserves phase, room, vote, and results across disconnect/reconnect in every phase", () => {
    const cycle = (state: RunState, now: number): RunState => {
      let next = mustOk(state, { type: "player:disconnect", playerId: "p2" }, now);
      expect(next.phase).toBe(state.phase);
      expect(next.players.find((p) => p.id === "p2")?.connected).toBe(false);
      next = mustOk(next, { type: "player:connect", playerId: "p2" }, now + 1);
      expect(next.phase).toBe(state.phase);
      expect(next.players.find((p) => p.id === "p2")?.connected).toBe(true);
      return next;
    };

    // map
    let state = startRun(2);
    state = cycle(state, T0 + 10);
    expect(state.vote?.id).toBe("map:L1");

    // room intro/active
    state = enterAttackRoomForTest(state, T0 + 20);
    expect(state.currentRoom?.roomState.phase).toBe("intro");
    state = cycle(state, T0 + 21);
    expect(state.currentRoom).not.toBeNull();
    let now = T0 + 30;
    for (let i = 0; i < 40; i += 1) {
      now += 50;
      state = tickRunRoom(state, new Map(), now).state;
    }
    expect(state.currentRoom?.roomState.phase).toBe("active");
    state = cycle(state, now + 5);
    expect(state.currentRoom?.roomState.phase).toBe("active");

    // cleared countdown
    const nodeId = state.currentNodeId;
    if (!nodeId) throw new Error("missing node");
    state = withClearedRoomAtNode(state, nodeId);
    expect(state.currentRoom?.roomState.phase).toBe("cleared");
    state = cycle(state, now + 20);

    // reward
    state = tickRunRoom(state, new Map(), now + 30).state;
    expect(state.phase).toBe("reward");
    expect(state.vote?.kind).toBe("reward");
    state = cycle(state, now + 40);
    expect(state.vote?.kind).toBe("reward");

    // results
    const bossNodeId = state.map?.bossNodeId;
    if (!bossNodeId) throw new Error("missing boss");
    state = withClearedRoomAtNode(state, bossNodeId);
    state = tickRunRoom(state, new Map(), now + 50).state;
    expect(state.phase).toBe("results");
    state = cycle(state, now + 60);
    expect(state.results?.outcome).toBe("victory");
  });

  it("disconnect/reconnect during a room tick ignores disconnected inputs and updates on reconnect", () => {
    let state = startRun(2);
    state = enterAttackRoomForTest(state, T0 + 10);
    let now = T0 + 10;
    for (let i = 0; i < 40; i += 1) {
      now += 50;
      state = tickRunRoom(state, new Map(), now).state;
    }
    expect(state.currentRoom?.roomState.phase).toBe("active");
    now += 10;
    state = mustOk(state, { type: "player:disconnect", playerId: "p2" }, now);
    const room = state.currentRoom;
    if (!room) throw new Error("missing room");
    const input: InputFrame = { ...neutralInput(0), moveX: 1 };
    const beforeP2 = room.roomState.players.find((p) => p.id === 2)?.actor.x;
    now += 50;
    let tick = tickRunRoom(
      state,
      new Map([
        [1, input],
        [2, input],
      ]),
      now,
    );
    state = tick.state;
    const afterP2 = state.currentRoom?.roomState.players.find((p) => p.id === 2)?.actor.x;
    expect(afterP2).toBe(beforeP2);
    now += 10;
    state = mustOk(state, { type: "player:connect", playerId: "p2" }, now);
    now += 50;
    tick = tickRunRoom(state, new Map([[2, input]]), now);
    state = tick.state;
    const movedP2 = state.currentRoom?.roomState.players.find((p) => p.id === 2)?.actor.x;
    expect(movedP2).not.toBe(beforeP2);
  });
});

describe("run engine fuzz invariants", () => {
  it("survives deterministic random command/clock sequences without inconsistent state", () => {
    let seed = 0x12345678;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
    const pick = <T>(items: readonly T[]): T =>
      items[Math.floor(rand() * items.length) % items.length] as T;
    let state = createRun({
      roomCode: "FUZZ01",
      nowMs: T0,
      players: playerInits(3),
      seed: "K7M2QX",
    });
    let now = T0;
    const ids = ["p1", "p2", "p3", "p4", "ghost"];
    for (let step = 0; step < 400; step += 1) {
      const before = state;
      now += Math.floor(rand() * 5000);
      const roll = rand();
      let command: RunCommand;
      if (roll < 0.12) {
        command = {
          type: "room:join",
          playerId: pick(ids),
          name: `Name ${Math.floor(rand() * 9)}`,
        };
      } else if (roll < 0.22) {
        command = { type: "game:start", playerId: pick(ids) };
      } else if (roll < 0.42 && (state.phase === "map" || state.phase === "reward") && state.vote) {
        command = {
          type: "vote:cast",
          playerId: pick(ids),
          voteId: rand() < 0.8 ? state.vote.id : "wrong",
          option: rand() < 0.8 ? pick(state.vote.options) : "nope",
        };
      } else if (roll < 0.48) {
        command = { type: "map:enter", playerId: pick(ids) };
      } else if (roll < 0.56) {
        command = { type: "run:abandon", playerId: pick(ids) };
      } else if (roll < 0.64) {
        command = { type: "game:rematch", playerId: pick(ids) };
      } else if (roll < 0.7) {
        command = { type: "game:toLobby", playerId: pick(ids) };
      } else if (roll < 0.78) {
        command = { type: "player:disconnect", playerId: pick(ids) };
      } else if (roll < 0.88) {
        command = { type: "player:connect", playerId: pick(ids) };
      } else if (roll < 0.94) {
        command = { type: "lobby:kick", playerId: pick(ids), targetId: pick(ids) };
      } else {
        command = { type: "room:leave", playerId: pick(ids) };
      }
      const result = applyRunCommand(state, command, now);
      if (!result.ok) {
        expect(result.state).toBe(before);
        expect(result.error.code).toBeTypeOf("string");
      } else {
        expect(result.state.version).toBeGreaterThan(before.version);
        state = result.state;
      }
      if (state.phase === "room" && state.currentRoom) {
        const inputs = new Map<number, InputFrame>();
        for (const player of state.players) {
          if (!player.connected) continue;
          if (rand() < 0.4) {
            inputs.set(player.actorId, {
              ...neutralInput(0),
              moveX: rand() < 0.5 ? 1 : -1,
              fire: rand() < 0.5,
            });
          }
        }
        const tick = tickRunRoom(state, inputs, now);
        expect(tick.state.version).toBeGreaterThanOrEqual(state.version);
        state = tick.state;
      } else if (rand() < 0.3) {
        state = advanceRunClock(state, now);
      }
      // Invariants.
      expect(["lobby", "map", "room", "reward", "results"]).toContain(state.phase);
      expect(state.players.length).toBeLessThanOrEqual(4);
      expect(new Set(state.players.map((p) => p.id)).size).toBe(state.players.length);
      expect(new Set(state.players.map((p) => p.slot)).size).toBe(state.players.length);
      if (state.hostId !== null) {
        const host = state.players.find((p) => p.id === state.hostId);
        expect(host?.connected).toBe(true);
      }
      if (state.phase === "lobby") {
        expect(state.runSeed).toBeNull();
        expect(state.map).toBeNull();
        expect(state.results).toBeNull();
        expect(state.currentRoom).toBeNull();
        expect(state.vote).toBeNull();
        expect(state.singleOption).toBeNull();
      }
      if (state.phase === "map" || state.phase === "reward") {
        expect(state.currentRoom).toBeNull();
        expect(state.results).toBeNull();
        if (state.singleOption !== null) {
          expect(state.phase).toBe("map");
          expect(state.vote).toBeNull();
        }
      }
      if (state.phase === "room") {
        expect(state.currentRoom).not.toBeNull();
        expect(state.vote).toBeNull();
        expect(state.singleOption).toBeNull();
        expect(state.results).toBeNull();
      }
      if (state.phase === "results") {
        expect(state.results).not.toBeNull();
        expect(state.vote).toBeNull();
        expect(state.singleOption).toBeNull();
        expect(state.currentRoom).toBeNull();
        const results = state.results;
        if (results) {
          expect(results.roomsCleared).toBeLessThanOrEqual(6);
          expect(results.seed.length).toBeGreaterThan(0);
          const awards = results.players.flatMap((p) => p.awards);
          expect(new Set(awards.map((a) => a.id)).size).toBe(awards.length);
          expect(awards.length).toBeLessThanOrEqual(AWARD_DEFINITIONS.length);
        }
      }
    }
  });
});
