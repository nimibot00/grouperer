import {
  ENEMY_FLAG_BITS,
  ENEMY_FSM_CODES,
  ENEMY_KIND_CODES,
  type EnemyTuple,
  type FrameEnemyFsm,
  type FrameProjectileKind,
  type GameFrame,
  type ObjectiveState,
  PLAYER_FLAG_BITS,
  PLAYER_STATUS_CODES,
  type PlayerTuple,
  PROJECTILE_KIND_CODES,
  type ProjectileTuple,
} from "@grouperer/protocol";
import type { ActorKind } from "../actors.js";
import { isBraced } from "../physics/collision.js";
import type { RoomState } from "../room/types.js";
import { aliveEnemyCount, pendingEnemyCount } from "../room/types.js";

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function clampInt(value: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

function enemyKindCode(kind: ActorKind): number {
  return (ENEMY_KIND_CODES as Readonly<Record<string, number>>)[kind] ?? 0;
}

function fsmCode(state: string): number {
  return (ENEMY_FSM_CODES as Readonly<Record<string, number>>)[state] ?? ENEMY_FSM_CODES.approach;
}

function playerStatusCode(status: string): number {
  if (status === "downed") return PLAYER_STATUS_CODES.down;
  if (status === "out") return PLAYER_STATUS_CODES.out;
  return PLAYER_STATUS_CODES.up;
}

/** Build the compact HUD objective state for any room script (C7 §3). */
export function buildRoomObjective(room: RoomState): ObjectiveState {
  if (room.roomType === "attack") {
    const wave = clampInt(room.waveIndex + 1, 1);
    return {
      k: "attack",
      wave,
      wavesTotal: clampInt(
        room.encounter.kind === "attack" ? room.encounter.waves.length : 1,
        1,
        3,
      ),
      alive: aliveEnemyCount(room),
      pending: pendingEnemyCount(room),
      ...(room.waveBeatRemaining !== null ? { nextWaveTicks: room.waveBeatRemaining } : {}),
    };
  }
  if (room.roomType === "defend") {
    const hearth = room.hearth;
    return {
      k: "defend",
      timerTicks: clampInt(room.defendTimerTicks, 0),
      hearth: [
        round2(hearth?.x ?? 0),
        round2(hearth?.z ?? 0),
        clampInt(hearth?.hp ?? 0, 0),
        clampInt(hearth?.maxHp ?? 0, 0),
      ],
    };
  }
  if (room.roomType === "puzzle_rune") {
    if (room.puzzle?.kind !== "rune") throw new Error("rune room is missing rune puzzle state");
    const puzzle = room.puzzle;
    return {
      k: "rune",
      seq: [...puzzle.sequence],
      activeIndex: clampInt(puzzle.activeIndex, 0),
      pads: puzzle.pads.map((pad) => [
        round2(pad.x),
        round2(pad.z),
        pad.glyph,
        pad.lit ? 1 : 0,
        clampInt(pad.occupancyTicks, 0),
      ]),
    };
  }
  if (room.roomType === "puzzle_ember") {
    if (room.puzzle?.kind !== "ember") throw new Error("ember room is missing ember puzzle state");
    const puzzle = room.puzzle;
    return {
      k: "ember",
      sockets: puzzle.sockets.map((socket) => [
        clampInt(socket.id, 0),
        round2(socket.x),
        round2(socket.z),
        socket.glyph,
        socket.delivered ? 1 : 0,
      ]),
      embers: puzzle.embers.map((ember) => [
        clampInt(ember.id, 0),
        round2(ember.x),
        round2(ember.z),
        ember.carrierId ?? -1,
        clampInt(ember.socketId, 0),
        clampInt(ember.pickupLockTicks, 0),
        clampInt(ember.rollTicksRemaining, 0),
      ]),
    };
  }
  if (room.roomType === "elite") {
    const eliteKind = room.encounter.kind === "elite" ? room.encounter.eliteKind : "bully";
    return { k: "elite", eliteKind };
  }
  const phase = clampInt(room.boss?.hpPhase ?? 1, 1, 3);
  return { k: "boss", phase: phase as 1 | 2 | 3 };
}

function playerTuple(room: RoomState, player: RoomState["players"][number]): PlayerTuple {
  const actor = player.actor;
  let flags = 0;
  if (isBraced(actor)) flags |= PLAYER_FLAG_BITS.braced;
  if (player.sim.dashTicksRemaining > 0) flags |= PLAYER_FLAG_BITS.dashing;
  if (actor.invulnerableTicks > 0) flags |= PLAYER_FLAG_BITS.invulnerable;
  if (
    room.puzzle?.kind === "ember" &&
    room.puzzle.embers.some((ember) => ember.carrierId === player.id)
  ) {
    flags |= PLAYER_FLAG_BITS.carryingEmber;
  }
  if (player.reviveAnchor !== null) flags |= PLAYER_FLAG_BITS.channeling;
  if (player.rechannelLock > 0) flags |= PLAYER_FLAG_BITS.rechannelLock;
  if (actor.status === "out") flags |= PLAYER_FLAG_BITS.out;
  return [
    clampInt(player.id, 0),
    round2(actor.x),
    round2(actor.z),
    round2(actor.facingX),
    round2(actor.facingZ),
    clampInt(actor.hp, 0),
    clampInt(actor.maxHp, 0),
    playerStatusCode(actor.status),
    flags,
    clampInt(player.sim.dashCooldownTicks, 0),
    clampInt(room.reviveProgress[player.id] ?? 0, 0),
    clampInt(player.bleedoutTicks, 0),
  ];
}

function enemyTuple(room: RoomState, enemy: RoomState["enemies"][number]): EnemyTuple {
  const actor = enemy.actor;
  let fsm: FrameEnemyFsm = enemy.brain.phase;
  let windup = enemy.brain.phase === "windup" ? enemy.brain.windupTicks : 0;
  let stunned = false;
  if (room.elite?.id === actor.id) {
    const elite = room.elite;
    if (elite.kind === "bully") {
      fsm = elite.phase;
      windup =
        elite.phase === "slam_windup" || elite.phase === "charge_windup"
          ? elite.windupTicksRemaining
          : 0;
      stunned = elite.phase === "stunned";
    } else {
      fsm = elite.stopTicksRemaining > 0 ? "stopped" : "rolling";
      windup = 0;
    }
  } else if (room.boss?.id === actor.id) {
    const boss = room.boss;
    fsm = boss.fsmPhase;
    windup = boss.fsmPhase.endsWith("_windup") ? boss.windupTicksRemaining : 0;
  }
  let flags = 0;
  if (actor.launchTicksRemaining > 0) flags |= ENEMY_FLAG_BITS.launched;
  if (actor.invulnerableTicks > 0) flags |= ENEMY_FLAG_BITS.invulnerable;
  if (stunned) flags |= ENEMY_FLAG_BITS.stunned;
  return [
    clampInt(actor.id, 0),
    enemyKindCode(actor.kind),
    round2(actor.x),
    round2(actor.z),
    round2(actor.facingX),
    round2(actor.facingZ),
    clampInt(actor.hp, 0),
    clampInt(actor.maxHp, 0),
    fsmCode(fsm),
    clampInt(windup, 0),
    flags,
  ];
}

function projectileTuple(room: RoomState): ProjectileTuple[] {
  return [...room.projectiles]
    .sort((a, b) => a.id - b.id)
    .slice(0, 64)
    .map((orb) => [
      clampInt(orb.id, 0),
      PROJECTILE_KIND_CODES[orb.kind as FrameProjectileKind] ?? 1,
      round2(orb.x),
      round2(orb.z),
      round2(orb.vx),
      round2(orb.vz),
      clampInt(orb.ttlTicks, 0),
    ]);
}

export interface BuildGameFrameOptions {
  /** Input epoch (increments at room start/reconnect). */
  readonly epoch: number;
  /** Last input seq applied for this recipient, or -1 before the first input. */
  readonly ack?: number;
  /** Optional explicit server tick override; defaults to activeTick (tick during intro). */
  readonly tick?: number;
}

/** Default frame tick: active schedule tick (intro uses the room tick before active starts). */
export function frameTickForRoom(room: RoomState): number {
  return room.phase === "intro" ? room.tick : room.activeTick;
}

/** Build one complete compact per-recipient game frame from the authoritative room state. */
export function buildGameFrame(room: RoomState, options: BuildGameFrameOptions): GameFrame {
  const epoch = clampInt(options.epoch, 0);
  const ack = clampInt(options.ack ?? -1, -1);
  const tick = clampInt(options.tick ?? frameTickForRoom(room), 0);
  const players = [...room.players]
    .sort((a, b) => a.id - b.id)
    .slice(0, 4)
    .map((player) => playerTuple(room, player));
  const enemies = [...room.enemies]
    .filter((enemy) => enemy.actor.status === "up")
    .sort((a, b) => a.actor.id - b.actor.id)
    .slice(0, 40)
    .map((enemy) => enemyTuple(room, enemy));
  return {
    e: epoch,
    t: tick,
    a: ack,
    s: room.phase,
    o: buildRoomObjective(room),
    p: players,
    n: enemies,
    b: projectileTuple(room),
  };
}

/** Build one frame per roster player with per-recipient acks (C7 game:frame). */
export function buildPlayerGameFrames(
  room: RoomState,
  options: {
    readonly epoch: number;
    readonly acks?: Readonly<Record<number, number>>;
    readonly tick?: number;
  },
): GameFrame[] {
  const players = [...room.players].sort((a, b) => a.id - b.id);
  return players.map((player) =>
    buildGameFrame(room, {
      epoch: options.epoch,
      ack: options.acks?.[player.id] ?? -1,
      ...(options.tick !== undefined ? { tick: options.tick } : {}),
    }),
  );
}
