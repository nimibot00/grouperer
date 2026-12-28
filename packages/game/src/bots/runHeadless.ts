import type { InputFrame, TeamStats } from "@grouperer/protocol";
import { ownedBoonList } from "../content/boons.js";
import { THE_LONG_NIGHT_CONFIG } from "../content/boss.js";
import { BIG_BULLY_CONFIG } from "../content/elites.js";
import { BULWARK_CONFIG } from "../content/enemies.js";
import { eventCodeFor } from "../content/events.js";
import type { GameEvent } from "../events.js";
import { buildGameFrame } from "../frame/buildFrame.js";
import type { MapNode } from "../generators/map.js";
import { createRng } from "../rng.js";
import type { RoomState } from "../room/types.js";
import type { RunState } from "../run/engine.js";
import { applyRunCommand, createRun, tickRunRoom } from "../run/engine.js";
import type { RunResults, RunResultsPlayer } from "../run/results.js";
import { computeResults, mergeRoomStats } from "../run/results.js";
import { createBotPolicy } from "./policies.js";
import type {
  BotObjectiveView,
  BotPolicy,
  BotPolicyKind,
  BotTelegraphView,
  BotView,
} from "./types.js";
import { botEnemyView, botPlayerView } from "./types.js";

export type HeadlessMapVotePolicy = "attack-first" | "defend-first" | "seeded";
export type HeadlessRewardVotePolicy = "seeded" | "utility";

export interface RunHeadlessRunOptions {
  /** Run seed (6-char seed alphabet string); defaults to K7M2QX. */
  readonly seed?: string;
  readonly playerCount?: number;
  /** Per-player bot policies in slot order; defaults to all "team". */
  readonly policies?: readonly BotPolicyKind[] | BotPolicyKind;
  /** Total room-tick budget (default 120000); exceeding yields outcome "timeout". */
  readonly tickBudget?: number;
  readonly mapVotePolicy?: HeadlessMapVotePolicy;
  readonly rewardVotePolicy?: HeadlessRewardVotePolicy;
  /** Test-only perfect aimbot (C8 §2); defaults true for headless solvability/telemetry. */
  readonly testOnlyAimbot?: boolean;
}

export interface RunRoomReport {
  readonly nodeId: string;
  readonly type: MapNode["type"];
  readonly title: string;
  readonly depth: number;
  readonly ticks: number;
  readonly roomPhase: "cleared" | "failed" | "timeout";
  readonly hearthHpMin: number | null;
  readonly peakEnemies: number;
  readonly peakProjectiles: number;
}

export interface RunFrameStats {
  readonly samples: number;
  readonly maxBytes: number;
  readonly maxEnemies: number;
  readonly maxProjectiles: number;
}

export interface RunReport {
  readonly outcome: "victory" | "defeat" | "timeout";
  readonly reason: RunResults["reason"] | "tick_budget";
  readonly seed: string;
  readonly playerCount: number;
  /** Rooms attempted in order (also exposed as `roomPath`). */
  readonly nodePath: readonly RunRoomReport[];
  readonly roomPath: readonly RunRoomReport[];
  readonly roomTypes: readonly MapNode["type"][];
  readonly roomsCleared: number;
  readonly totalTicks: number;
  readonly durationMs: number;
  readonly boons: readonly { readonly id: string; readonly tier: number }[];
  readonly team: TeamStats;
  readonly players: readonly RunResultsPlayer[];
  readonly hearthMinHp: number | null;
  readonly peakEnemies: number;
  readonly peakProjectiles: number;
  readonly invariantViolations: readonly string[];
  readonly frameStats: RunFrameStats;
  readonly eventCounts: Readonly<Record<string, number>>;
  readonly tickBudget: number;
}

interface ActiveRoomReport {
  nodeId: string;
  type: MapNode["type"];
  title: string;
  depth: number;
  ticks: number;
  hearthHpMin: number | null;
  peakEnemies: number;
  peakProjectiles: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function makeSeedFromBase(base: string, index: number): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  if (index === 0) return base;
  const chars = [...base.padEnd(6, "A").slice(0, 6)].map((ch) => {
    const pos = alphabet.indexOf(ch);
    return alphabet[(Math.max(pos, 0) + index * 7) % alphabet.length] ?? "A";
  });
  return chars.join("");
}

function mapNodeFor(run: RunState, nodeId: string): MapNode | null {
  return run.map?.nodes.find((node) => node.id === nodeId) ?? null;
}

function chooseMapOption(
  run: RunState,
  playerId: string,
  voteId: string,
  seed: string,
  policy: HeadlessMapVotePolicy,
): string {
  const vote = run.vote;
  if (!vote) throw new Error("missing map vote");
  const options = [...vote.options];
  if (policy === "seeded") {
    return createRng(`${seed}:map-vote:${voteId}:${playerId}`).pick(options);
  }
  const scoreOf = (nodeId: string): number => {
    const node = mapNodeFor(run, nodeId);
    if (!node) return 0;
    if (policy === "defend-first") {
      return node.type === "defend"
        ? 3
        : node.type === "attack"
          ? 2
          : node.type === "puzzle"
            ? 1
            : 0;
    }
    return node.type === "attack" ? 3 : node.type === "defend" ? 2 : node.type === "puzzle" ? 1 : 0;
  };
  let best = 0;
  for (const option of options) best = Math.max(best, scoreOf(option));
  const tied = options.filter((option) => scoreOf(option) === best);
  if (tied.length === 1 && tied[0] !== undefined) return tied[0];
  const rng = createRng(`${seed}:map-vote:${voteId}:${playerId}`);
  return rng.pick(tied.length > 0 ? tied : options);
}

function chooseRewardOption(
  run: RunState,
  playerId: string,
  voteId: string,
  seed: string,
  policy: HeadlessRewardVotePolicy,
): string {
  const vote = run.vote;
  if (!vote) throw new Error("missing reward vote");
  const options = [...vote.options];
  if (policy === "seeded") {
    return createRng(`${seed}:reward-vote:${voteId}:${playerId}`).pick(options);
  }
  const utility = ["hearty_stew", "second_helpings", "sharp_wick", "shoulder_pads", "hot_hands"];
  const score = (id: string): number => {
    const index = utility.indexOf(id);
    return index >= 0 ? utility.length - index : 0;
  };
  let best = -1;
  for (const option of options) best = Math.max(best, score(option));
  const tied = options.filter((option) => score(option) === best);
  const rng = createRng(`${seed}:reward-vote:${voteId}:${playerId}`);
  return rng.pick(tied.length > 0 ? tied : options);
}

function enemyWindup(room: RoomState, enemy: RoomState["enemies"][number]): number {
  const actor = enemy.actor;
  if (room.elite?.id === actor.id) {
    if (room.elite.kind === "bully") {
      return room.elite.phase === "slam_windup" || room.elite.phase === "charge_windup"
        ? room.elite.windupTicksRemaining
        : 0;
    }
    return 0;
  }
  if (room.boss?.id === actor.id) {
    return room.boss.fsmPhase.endsWith("_windup") ? room.boss.windupTicksRemaining : 0;
  }
  return enemy.brain.phase === "windup" ? enemy.brain.windupTicks : 0;
}

function collectTelegraphs(room: RoomState): BotTelegraphView[] {
  const telegraphs: BotTelegraphView[] = [];
  for (const enemy of room.enemies) {
    if (enemy.actor.status !== "up") continue;
    if (enemy.actor.kind === "bulwark" && enemy.brain.phase === "windup") {
      telegraphs.push({
        x: enemy.brain.anchorX,
        z: enemy.brain.anchorZ,
        radius: BULWARK_CONFIG.slamRadius,
      });
    }
  }
  if (room.elite?.kind === "bully" && room.elite.phase === "slam_windup") {
    telegraphs.push({
      x: room.elite.anchorX,
      z: room.elite.anchorZ,
      radius: BIG_BULLY_CONFIG.slamRange,
    });
  }
  if (room.boss !== null) {
    if (room.boss.fsmPhase === "stomp_windup") {
      telegraphs.push({
        x: room.boss.anchorX,
        z: room.boss.anchorZ,
        radius: THE_LONG_NIGHT_CONFIG.stompRadius,
      });
    } else if (room.boss.fsmPhase === "shockwave_windup") {
      telegraphs.push({
        x: room.boss.anchorX,
        z: room.boss.anchorZ,
        radius: THE_LONG_NIGHT_CONFIG.shockwaveEndRadius,
      });
    }
  }
  return telegraphs;
}

function teamObjective(
  room: RoomState,
  actorId: number,
  standingConnectedActorIds: readonly number[],
): BotObjectiveView | undefined {
  if (!standingConnectedActorIds.includes(actorId)) return undefined;
  if (room.roomType === "puzzle_rune" && room.puzzle?.kind === "rune") {
    if (room.puzzle.solved) return undefined;
    if (standingConnectedActorIds[0] !== actorId) return undefined;
    const glyph = room.puzzle.sequence[room.puzzle.activeIndex];
    const pad = room.puzzle.pads.find((candidate) => candidate.glyph === glyph);
    if (!pad) return undefined;
    return { kind: "rune", targetX: pad.x, targetZ: pad.z, standRadius: 0.2 };
  }
  if (room.roomType === "puzzle_ember" && room.puzzle?.kind === "ember") {
    if (room.puzzle.solved) return undefined;
    const puzzle = room.puzzle;
    const carried = puzzle.embers.find((ember) => ember.carrierId === actorId);
    if (carried) {
      const socket = puzzle.sockets.find(
        (candidate) => candidate.id === carried.socketId && !candidate.delivered,
      );
      if (!socket) return undefined;
      return {
        kind: "ember",
        targetX: socket.x,
        targetZ: socket.z,
        interact: true,
        standRadius: 0.4,
      };
    }
    const free = puzzle.embers
      .filter((ember) => ember.carrierId === null)
      .sort((a, b) => a.id - b.id);
    const index = standingConnectedActorIds.indexOf(actorId);
    if (index < 0 || index >= free.length) return undefined;
    const target = free[index];
    if (!target) return undefined;
    return {
      kind: "ember",
      targetX: target.x,
      targetZ: target.z,
      interact: true,
      standRadius: 0.3,
    };
  }
  if (room.roomType === "defend") {
    const hearth = room.hearth;
    return {
      kind: "defend",
      targetX: hearth?.x ?? 0,
      targetZ: hearth?.z ?? 0,
      standRadius: 2.2,
    };
  }
  return undefined;
}

function buildBotInputs(
  run: RunState,
  room: RoomState,
  bots: ReadonlyMap<number, BotPolicy>,
): Map<number, InputFrame> {
  const inputs = new Map<number, InputFrame>();
  const connectedActorIds = run.players
    .filter((player) => player.connected)
    .map((player) => player.actorId)
    .sort((a, b) => a - b);
  const connectedSet = new Set(connectedActorIds);
  const standingConnectedActorIds = room.players
    .filter((player) => connectedSet.has(player.id) && player.actor.status === "up")
    .map((player) => player.id)
    .sort((a, b) => a - b);
  const telegraphs = collectTelegraphs(room);
  const playerViews = room.players.map((player) => botPlayerView(player.actor, player.sim));
  const enemies = room.enemies
    .filter((enemy) => enemy.actor.status === "up")
    .map((enemy) => ({
      ...botEnemyView(enemy.actor),
      windupTicksRemaining: enemyWindup(room, enemy),
    }));
  for (const player of room.players) {
    if (!connectedSet.has(player.id)) continue;
    const policy = bots.get(player.id);
    if (!policy) continue;
    let objective: BotObjectiveView | undefined;
    if (policy.kind === "team") {
      objective = teamObjective(room, player.id, standingConnectedActorIds);
    }
    const view: BotView = {
      tick: room.activeTick,
      selfId: player.id,
      players: playerViews,
      enemies,
      geometry: room.geometry,
      telegraphs,
      ...(objective !== undefined ? { objective } : {}),
    };
    const decision = policy.decide(view);
    inputs.set(player.id, {
      seq: room.activeTick,
      moveX: clamp01(decision.moveX),
      moveY: clamp01(decision.moveY),
      aimX: clamp01(decision.aimX),
      aimY: clamp01(decision.aimY),
      fire: decision.fire === true,
      dash: decision.dash === true,
      interact: decision.interact === true,
      viewTick: room.activeTick,
    });
  }
  return inputs;
}

function addViolation(violations: Set<string>, message: string): void {
  if (violations.size < 25) violations.add(message);
}

function checkRoomInvariants(room: RoomState, violations: Set<string>, frameBytes: number): void {
  if (room.players.length < 1 || room.players.length > 4) {
    addViolation(violations, `player count out of range: ${room.players.length}`);
  }
  if (room.enemies.length > 40) {
    addViolation(violations, `enemy cap exceeded: ${room.enemies.length}`);
  }
  if (room.projectiles.length > 64) {
    addViolation(violations, `projectile cap exceeded: ${room.projectiles.length}`);
  }
  if (!["intro", "active", "cleared", "failed"].includes(room.phase)) {
    addViolation(violations, `invalid room phase: ${String(room.phase)}`);
  }
  if (frameBytes > 6144) {
    addViolation(violations, `frame budget exceeded: ${frameBytes} bytes`);
  }
  const bounds = room.geometry.bounds;
  for (const player of room.players) {
    const actor = player.actor;
    if (
      !Number.isFinite(actor.x) ||
      !Number.isFinite(actor.z) ||
      !Number.isFinite(actor.hp) ||
      !Number.isFinite(actor.maxHp)
    ) {
      addViolation(violations, `non-finite player ${player.id}`);
      continue;
    }
    if (Math.abs(actor.x) > bounds.halfW + 0.2 || Math.abs(actor.z) > bounds.halfD + 0.2) {
      addViolation(violations, `player ${player.id} out of bounds`);
    }
    if (actor.hp < 0 || actor.hp > actor.maxHp) {
      addViolation(violations, `player ${player.id} hp out of range`);
    }
  }
  for (const enemy of room.enemies) {
    const actor = enemy.actor;
    if (!Number.isFinite(actor.x) || !Number.isFinite(actor.z) || !Number.isFinite(actor.hp)) {
      addViolation(violations, `non-finite enemy ${actor.id}`);
      continue;
    }
    if (
      Math.abs(actor.x) > bounds.halfW + actor.radius + 0.5 ||
      Math.abs(actor.z) > bounds.halfD + actor.radius + 0.5
    ) {
      addViolation(violations, `enemy ${actor.id} out of bounds`);
    }
  }
  for (const orb of room.projectiles) {
    if (
      !Number.isFinite(orb.x) ||
      !Number.isFinite(orb.z) ||
      !Number.isFinite(orb.vx) ||
      !Number.isFinite(orb.vz)
    ) {
      addViolation(violations, `non-finite projectile ${orb.id}`);
    }
  }
}

function createBotPoliciesForRun(
  options: RunHeadlessRunOptions,
  seed: string,
  playerCount: number,
): BotPolicy[] {
  const p = Array.isArray(options.policies)
    ? options.policies
    : options.policies !== undefined
      ? [options.policies]
      : [];
  const testOnlyAimbot = options.testOnlyAimbot !== false;
  const bots: BotPolicy[] = [];
  for (let index = 0; index < playerCount; index += 1) {
    const kind = p[index] ?? "team";
    const actorId = index + 1;
    bots.push(
      createBotPolicy(kind, {
        seed: `${seed}:bot:${actorId}:${kind}`,
        testOnlyAimbot,
      }),
    );
  }
  return bots;
}

/**
 * Drive a complete seeded run in-process (C8 §2): map/reward votes, real `stepRoom`
 * simulation with seeded bot policies, elites, boss, results, frame sampling, and invariant
 * checks. Deterministic for the same options; pure (no sockets or wall clock).
 */
export function runHeadlessRun(options: RunHeadlessRunOptions = {}): RunReport {
  const seed = options.seed ?? "K7M2QX";
  const playerCount = Math.max(1, Math.min(4, Math.floor(options.playerCount ?? 1)));
  const tickBudget = Math.max(1, Math.floor(options.tickBudget ?? 120_000));
  const mapVotePolicy = options.mapVotePolicy ?? "attack-first";
  const rewardVotePolicy = options.rewardVotePolicy ?? "seeded";
  const policies = createBotPoliciesForRun(options, seed, playerCount);
  const botByActor = new Map<number, BotPolicy>();
  for (let index = 0; index < policies.length; index += 1) {
    const policy = policies[index];
    if (policy) botByActor.set(index + 1, policy);
  }

  let run: RunState = createRun({
    roomCode: "HEADLESS",
    nowMs: 0,
    seed,
    players: Array.from({ length: playerCount }, (_, index) => ({
      id: `p${index + 1}`,
      name: `Bot ${index + 1}`,
    })),
  });
  const start = applyRunCommand(run, { type: "game:start", playerId: "p1" }, 0);
  if (!start.ok) throw new Error(`headless game:start failed: ${start.error.code}`);
  run = start.state;

  const violations = new Set<string>();
  const eventCounts: Record<string, number> = {};
  const roomReports: RunRoomReport[] = [];
  let activeRoom: ActiveRoomReport | null = null;
  let totalTicks = 0;
  let clockMs = 0;
  let frameStats: RunFrameStats = { samples: 0, maxBytes: 0, maxEnemies: 0, maxProjectiles: 0 };

  const recordEvent = (event: GameEvent): void => {
    const code = eventCodeFor(event);
    eventCounts[code] = (eventCounts[code] ?? 0) + 1;
  };

  const finishActiveRoom = (phase: RunRoomReport["roomPhase"]): void => {
    if (!activeRoom) return;
    roomReports.push({
      nodeId: activeRoom.nodeId,
      type: activeRoom.type,
      title: activeRoom.title,
      depth: activeRoom.depth,
      ticks: activeRoom.ticks,
      roomPhase: phase,
      hearthHpMin: activeRoom.hearthHpMin,
      peakEnemies: activeRoom.peakEnemies,
      peakProjectiles: activeRoom.peakProjectiles,
    });
    activeRoom = null;
  };

  const buildReport = (
    outcome: RunReport["outcome"],
    reason: RunReport["reason"],
    results: RunResults | null,
  ): RunReport => {
    const nodePath = [...roomReports];
    const roomTypes = nodePath.map((room) => room.type);
    const hearthValues = nodePath
      .map((room) => room.hearthHpMin)
      .filter((value): value is number => value !== null);
    const hearthMinHp = hearthValues.length > 0 ? Math.min(...hearthValues) : null;
    const peakEnemies = nodePath.reduce((max, room) => Math.max(max, room.peakEnemies), 0);
    const peakProjectiles = nodePath.reduce((max, room) => Math.max(max, room.peakProjectiles), 0);
    const players: readonly RunResultsPlayer[] = results?.players ?? [];
    const team: TeamStats = results?.team ?? {
      kills: 0,
      revives: 0,
      downs: 0,
      shoveLaunches: 0,
      pinballHits: 0,
      friendlyBumps: 0,
      wallBonks: 0,
      hearthDamageTaken: 0,
    };
    return {
      outcome,
      reason,
      seed,
      playerCount,
      nodePath,
      roomPath: nodePath,
      roomTypes,
      roomsCleared: results?.roomsCleared ?? run.clearedNodeIds.length,
      totalTicks,
      durationMs: results?.durationMs ?? clockMs,
      boons: results?.boons ?? ownedBoonList(run.boons),
      team,
      players,
      hearthMinHp,
      peakEnemies,
      peakProjectiles,
      invariantViolations: [...violations].sort(),
      frameStats,
      eventCounts,
      tickBudget,
    };
  };

  let iterations = 0;
  while (run.phase !== "results" && totalTicks < tickBudget && iterations < 200_000) {
    iterations += 1;
    if (run.phase === "map") {
      if (run.singleOption !== null) {
        const hostId = run.hostId;
        if (hostId === null) break;
        const result = applyRunCommand(run, { type: "map:enter", playerId: hostId }, clockMs);
        if (!result.ok) {
          addViolation(violations, `map:enter failed: ${result.error.code}`);
          break;
        }
        run = result.state;
        clockMs += 1;
      } else if (run.vote !== null) {
        const vote = run.vote;
        const voters = run.players.filter((player) => player.connected);
        for (const player of voters) {
          if (run.phase !== "map" || run.vote === null || run.vote.id !== vote.id) break;
          const option = chooseMapOption(run, player.id, vote.id, seed, mapVotePolicy);
          const result = applyRunCommand(
            run,
            { type: "vote:cast", playerId: player.id, voteId: vote.id, option },
            clockMs,
          );
          if (!result.ok) {
            addViolation(violations, `map vote cast failed: ${result.error.code}`);
            break;
          }
          run = result.state;
          clockMs += 1;
        }
      } else {
        addViolation(violations, "map phase without vote or single-option");
        break;
      }
    } else if (run.phase === "reward") {
      if (run.vote === null) {
        addViolation(violations, "reward phase without vote");
        break;
      }
      const vote = run.vote;
      const voters = run.players.filter((player) => player.connected);
      for (const player of voters) {
        if (run.phase !== "reward" || run.vote === null || run.vote.id !== vote.id) break;
        const option = chooseRewardOption(run, player.id, vote.id, seed, rewardVotePolicy);
        const result = applyRunCommand(
          run,
          { type: "vote:cast", playerId: player.id, voteId: vote.id, option },
          clockMs,
        );
        if (!result.ok) {
          addViolation(violations, `reward vote cast failed: ${result.error.code}`);
          break;
        }
        run = result.state;
        clockMs += 1;
      }
    } else if (run.phase === "room") {
      const current = run.currentRoom;
      if (current === null) {
        addViolation(violations, "room phase without current room");
        break;
      }
      if (activeRoom === null || activeRoom.nodeId !== current.nodeId) {
        const node = mapNodeFor(run, current.nodeId);
        activeRoom = {
          nodeId: current.nodeId,
          type: node?.type ?? "attack",
          title: current.spec.title,
          depth: node?.layer ?? 1,
          ticks: 0,
          hearthHpMin: null,
          peakEnemies: 0,
          peakProjectiles: 0,
        };
      }
      const roomBefore = current.roomState;
      const inputs = buildBotInputs(run, roomBefore, botByActor);
      clockMs += 50;
      const tickResult = tickRunRoom(run, inputs, clockMs);
      run = tickResult.state;
      totalTicks += 1;
      activeRoom.ticks += 1;
      for (const event of tickResult.events) recordEvent(event);
      const roomAfter = run.currentRoom?.roomState ?? roomBefore;
      const prevPeakEnemies = activeRoom.peakEnemies;
      const prevPeakProjectiles = activeRoom.peakProjectiles;
      activeRoom.peakEnemies = Math.max(activeRoom.peakEnemies, roomAfter.enemies.length);
      activeRoom.peakProjectiles = Math.max(
        activeRoom.peakProjectiles,
        roomAfter.projectiles.length,
      );
      if (roomAfter.hearth !== null) {
        activeRoom.hearthHpMin =
          activeRoom.hearthHpMin === null
            ? roomAfter.hearth.hp
            : Math.min(activeRoom.hearthHpMin, roomAfter.hearth.hp);
      }
      const shouldSampleFrame =
        activeRoom.ticks === 1 ||
        activeRoom.ticks % 10 === 0 ||
        roomAfter.enemies.length > prevPeakEnemies ||
        roomAfter.projectiles.length > prevPeakProjectiles;
      let frameBytes = frameStats.maxBytes;
      if (shouldSampleFrame) {
        const frame = buildGameFrame(roomAfter, {
          epoch: run.inputEpoch,
          ack: -1,
        });
        frameBytes = JSON.stringify(frame).length;
        frameStats = {
          samples: frameStats.samples + 1,
          maxBytes: Math.max(frameStats.maxBytes, frameBytes),
          maxEnemies: Math.max(frameStats.maxEnemies, frame.n.length),
          maxProjectiles: Math.max(frameStats.maxProjectiles, frame.b.length),
        };
      }
      if (activeRoom.ticks <= 2 || activeRoom.ticks % 10 === 0) {
        checkRoomInvariants(roomAfter, violations, frameBytes);
      }
      if (run.phase !== "room") {
        let roomPhase: RunRoomReport["roomPhase"] = "failed";
        if (roomAfter.phase === "cleared") roomPhase = "cleared";
        else if (roomAfter.phase === "failed") roomPhase = "failed";
        finishActiveRoom(roomPhase);
      }
    } else {
      addViolation(violations, `unexpected run phase: ${run.phase}`);
      break;
    }
  }

  if (run.phase === "results" && run.results !== null) {
    return buildReport(run.results.outcome, run.results.reason, run.results);
  }

  // Tick budget / early exit: build partial results from accumulated stats.
  const timeoutRoom = run.currentRoom?.roomState ?? null;
  if (timeoutRoom !== null) finishActiveRoom("timeout");
  let stats = run.stats;
  let playerStates = run.players;
  if (timeoutRoom !== null) {
    const synced = run.players;
    playerStates = synced;
    stats = mergeRoomStats(run.stats, timeoutRoom.stats, synced);
  }
  const partialSeed = run.runSeed ?? seed;
  const partial = computeResults({
    outcome: "defeat",
    reason: "time_cap",
    durationMs: Math.max(0, clockMs - (run.runStartedAtMs ?? 0)),
    roomsCleared: run.clearedNodeIds.length,
    seed: partialSeed,
    boons: ownedBoonList(run.boons),
    stats,
    players: playerStates,
  });
  return buildReport("timeout", "tick_budget", partial);
}

export { makeSeedFromBase };
