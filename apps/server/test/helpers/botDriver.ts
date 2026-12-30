import type { RoomState, RunState } from "@grouperer/game";
import {
  BIG_BULLY_CONFIG,
  type BotDecision,
  type BotObjectiveView,
  type BotPolicy,
  type BotTelegraphView,
  type BotView,
  BULWARK_CONFIG,
  botEnemyView,
  botPlayerView,
  createRng,
  THE_LONG_NIGHT_CONFIG,
} from "@grouperer/game";
import type { InputFrame } from "@grouperer/protocol";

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
    return { kind: "defend", targetX: hearth?.x ?? 0, targetZ: hearth?.z ?? 0, standRadius: 2.2 };
  }
  return undefined;
}

/** Compute test-only bot decisions from authoritative room state (C8 §2). */
export function buildRoomBotDecisions(
  run: RunState,
  room: RoomState,
  policies: ReadonlyMap<number, BotPolicy>,
): Map<number, BotDecision> {
  const decisions = new Map<number, BotDecision>();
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
    const policy = policies.get(player.id);
    if (!policy) continue;
    const objective =
      policy.kind === "team"
        ? teamObjective(room, player.id, standingConnectedActorIds)
        : undefined;
    const view: BotView = {
      tick: room.activeTick,
      selfId: player.id,
      players: playerViews,
      enemies,
      geometry: room.geometry,
      telegraphs,
      ...(objective !== undefined ? { objective } : {}),
    };
    decisions.set(player.id, policy.decide(view));
  }
  return decisions;
}

export function inputFromDecision(
  decision: BotDecision,
  seq: number,
  viewTick: number,
): InputFrame {
  return {
    seq,
    moveX: decision.moveX,
    moveY: decision.moveY,
    aimX: decision.aimX,
    aimY: decision.aimY,
    fire: decision.fire,
    dash: decision.dash,
    interact: decision.interact,
    viewTick,
  };
}

export type MapVotePolicy = "attack-first" | "defend-first" | "seeded";
export type RewardVotePolicy = "seeded" | "utility";

export function chooseMapOptionForTest(
  run: RunState,
  playerId: string,
  voteId: string,
  seed: string,
  policy: MapVotePolicy,
): string {
  const vote = run.vote;
  if (!vote) throw new Error("missing map vote");
  const options = [...vote.options];
  if (policy === "seeded") {
    return createRng(`${seed}:map-vote:${voteId}:${playerId}`).pick(options);
  }
  const nodeFor = (nodeId: string) => run.map?.nodes.find((node) => node.id === nodeId);
  const scoreOf = (nodeId: string): number => {
    const node = nodeFor(nodeId);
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
  if (tied.length > 0 && tied[0] !== undefined) return tied[0];
  return options[0] ?? "";
}

export function chooseRewardOptionForTest(
  run: RunState,
  playerId: string,
  voteId: string,
  seed: string,
  policy: RewardVotePolicy,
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
  if (tied.length > 0 && tied[0] !== undefined) return tied[0];
  return options[0] ?? "";
}
