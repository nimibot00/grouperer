import type { GlyphId, InputFrame, PlayerStats, TeamStats } from "@grouperer/protocol";
import type { PlayerSimState, StaticGeometry } from "@grouperer/sim";
import type { ActorStatus, CombatActor } from "../actors.js";
import type { BossRuntimeState } from "../ai/bossAi.js";
import type { EliteRuntimeState } from "../ai/eliteAi.js";
import type { EnemyBrain } from "../ai/enemyAi.js";
import type { EnemyHistory } from "../combat/history.js";
import type { EnemyProjectile } from "../combat/projectiles.js";
import type { BossPhase } from "../content/boss.js";
import type { TeamModifiers } from "../content/modifiers.js";
import type { GameEvent } from "../events.js";
import type {
  AttackEncounterSpec,
  BossEncounterSpec,
  DefendEncounterSpec,
  EliteEncounterSpec,
  EncounterSpec,
  EnemyCounts,
  PuzzleHarassEncounterSpec,
} from "../generators/encounter.js";
import { packSize } from "../generators/encounter.js";
import type { LayoutSpec } from "../generators/roomTypes.js";
import type { HearthState } from "../hearth.js";

export type RoomScriptType =
  "attack" | "defend" | "puzzle_rune" | "puzzle_ember" | "elite" | "boss";
export type RoomPhase = "intro" | "active" | "cleared" | "failed";
export type RoomFailureReason = "wipe" | "hearth_destroyed" | "time_cap";

export interface RunePadRuntime {
  readonly x: number;
  readonly z: number;
  readonly glyph: GlyphId;
  readonly lit: boolean;
  readonly occupancyTicks: number;
}

export interface RuneRoomState {
  readonly kind: "rune";
  readonly sequence: readonly GlyphId[];
  readonly pads: readonly RunePadRuntime[];
  readonly activeIndex: number;
  readonly solved: boolean;
}

export interface EmberSocketRuntime {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly glyph: GlyphId;
  readonly delivered: boolean;
}

export interface EmberRuntime {
  readonly id: number;
  readonly socketId: number;
  readonly glyph: GlyphId;
  readonly x: number;
  readonly z: number;
  /** Player id carrying this ember, or null when free/rolling. */
  readonly carrierId: number | null;
  readonly pickupLockTicks: number;
  readonly rollTicksRemaining: number;
  readonly rollDirX: number;
  readonly rollDirZ: number;
}

export interface EmberRoomState {
  readonly kind: "ember";
  readonly brazier: { readonly x: number; readonly z: number };
  readonly sockets: readonly EmberSocketRuntime[];
  readonly embers: readonly EmberRuntime[];
  readonly solved: boolean;
}

export type PuzzleRoomState = RuneRoomState | EmberRoomState;

export interface ReviveAnchor {
  readonly targetId: number;
  readonly x: number;
  readonly z: number;
}

export interface RoomPlayerState {
  readonly id: number;
  readonly slot: number;
  actor: CombatActor;
  sim: PlayerSimState;
  fireCooldown: number;
  reviveAnchor: ReviveAnchor | null;
  rechannelLock: number;
  bleedoutTicks: number;
  dashId: number;
  wallBonkedDashId: number;
}

export interface RoomEnemyState {
  readonly actor: CombatActor;
  readonly brain: EnemyBrain;
}

export interface PendingSpawn {
  readonly portal: number;
  /** Remaining enemies waiting to materialize (decremented as the cap allows). */
  readonly enemies: EnemyCounts;
  readonly readyTick: number;
  readonly focus: "hearth" | "players" | null;
}

export interface RoomPlayerStatsBook {
  readonly [playerId: number]: PlayerStats;
}

export interface RoomStats {
  readonly players: RoomPlayerStatsBook;
  readonly team: TeamStats;
}

export interface RoomState {
  readonly seed: string;
  readonly nodeId: string;
  readonly roomType: RoomScriptType;
  readonly depth: number;
  readonly layout: LayoutSpec;
  readonly encounter:
    | AttackEncounterSpec
    | DefendEncounterSpec
    | PuzzleHarassEncounterSpec
    | EliteEncounterSpec
    | BossEncounterSpec;
  readonly geometry: StaticGeometry;
  readonly modifiers: TeamModifiers;
  readonly maxActiveTicks: number;

  readonly phase: RoomPhase;
  readonly phaseTicks: number;
  readonly tick: number;
  readonly activeTick: number;
  readonly activeStartTick: number;
  readonly done: boolean;
  readonly failureReason: RoomFailureReason | null;

  readonly players: readonly RoomPlayerState[];
  readonly enemies: readonly RoomEnemyState[];
  readonly projectiles: readonly EnemyProjectile[];
  readonly hearth: HearthState | null;

  readonly defendTimerTicks: number;
  readonly defendBatchCursor: number;
  readonly puzzleBatchCursor: number;
  readonly puzzle: PuzzleRoomState | null;
  readonly elite: EliteRuntimeState | null;
  readonly boss: BossRuntimeState | null;

  readonly pendingSpawns: readonly PendingSpawn[];
  readonly waveIndex: number;
  readonly waveStartTick: number;
  readonly waveBatchCursor: number;
  readonly waveBeatRemaining: number | null;

  readonly nextEnemyId: number;
  readonly nextProjectileId: number;
  readonly enemyHistory: EnemyHistory;
  readonly hitKeys: readonly string[];
  readonly reviveProgress: Readonly<Record<number, number>>;
  readonly stats: RoomStats;
}

export interface RoomStepResult {
  readonly state: RoomState;
  readonly events: readonly GameEvent[];
}

export type RoomInputs = ReadonlyMap<number, InputFrame>;

export type RoomObjective =
  | {
      readonly kind: "attack";
      readonly wave: number;
      readonly wavesTotal: number;
      readonly alive: number;
      readonly pending: number;
      readonly waveBeatTicksRemaining: number | null;
    }
  | {
      readonly kind: "defend";
      readonly timerTicks: number;
      readonly timerTotalTicks: number;
      readonly hearthHp: number;
      readonly hearthMaxHp: number;
      readonly hearthX: number;
      readonly hearthZ: number;
    }
  | {
      readonly kind: "rune";
      readonly seq: readonly GlyphId[];
      readonly activeIndex: number;
      readonly solved: boolean;
      readonly pads: readonly {
        readonly x: number;
        readonly z: number;
        readonly glyph: GlyphId;
        readonly lit: boolean;
        readonly occupancyTicks: number;
      }[];
    }
  | {
      readonly kind: "ember";
      readonly solved: boolean;
      readonly sockets: readonly {
        readonly id: number;
        readonly x: number;
        readonly z: number;
        readonly glyph: GlyphId;
        readonly delivered: boolean;
      }[];
      readonly embers: readonly {
        readonly id: number;
        readonly x: number;
        readonly z: number;
        readonly carrierId: number;
        readonly socketId: number;
        readonly glyph: GlyphId;
        readonly pickupLockTicks: number;
        readonly rollTicksRemaining: number;
      }[];
    }
  | {
      readonly kind: "elite";
      readonly eliteKind: "bully" | "roller";
      readonly hp: number;
      readonly maxHp: number;
      readonly phase: string;
    }
  | {
      readonly kind: "boss";
      readonly bossKind: "long_night";
      readonly hp: number;
      readonly maxHp: number;
      readonly phase: BossPhase;
      readonly fsmPhase: string;
    };

export const MAX_ROOM_ACTIVE_TICKS = 45 * 60 * 20; // 45 min backstop at 20 Hz

export function neutralInput(viewTick = 0): InputFrame {
  return {
    seq: 0,
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    fire: false,
    dash: false,
    interact: false,
    viewTick,
  };
}

export function aliveEnemyCount(state: RoomState): number {
  return state.enemies.filter((enemy) => enemy.actor.status === "up").length;
}

export function pendingEnemyCount(state: RoomState): number {
  let pending = state.pendingSpawns.reduce((sum, spawn) => sum + packSize(spawn.enemies), 0);
  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    const wave = state.encounter.waves[state.waveIndex];
    if (wave) {
      for (let i = state.waveBatchCursor; i < wave.batches.length; i += 1) {
        const batch = wave.batches[i];
        if (batch) pending += packSize(batch.enemies);
      }
    }
  } else if (state.roomType === "defend" && state.encounter.kind === "defend") {
    for (let i = state.defendBatchCursor; i < state.encounter.batches.length; i += 1) {
      const batch = state.encounter.batches[i];
      if (batch) pending += packSize(batch.enemies);
    }
  } else if (
    (state.roomType === "puzzle_rune" || state.roomType === "puzzle_ember") &&
    state.encounter.kind === "puzzle_harass"
  ) {
    for (let i = state.puzzleBatchCursor; i < state.encounter.batches.length; i += 1) {
      const batch = state.encounter.batches[i];
      if (batch) pending += packSize(batch.enemies);
    }
  }
  return pending;
}

export function getRoomObjective(state: RoomState): RoomObjective {
  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    return {
      kind: "attack",
      wave: state.waveIndex + 1,
      wavesTotal: state.encounter.waves.length,
      alive: aliveEnemyCount(state),
      pending: pendingEnemyCount(state),
      waveBeatTicksRemaining: state.waveBeatRemaining,
    };
  }
  if (state.roomType === "elite" && state.encounter.kind === "elite") {
    const eliteActor = state.enemies.find(
      (enemy) =>
        enemy.actor.kind === "big_bully" ||
        enemy.actor.kind === "big_roller" ||
        enemy.actor.id === (state.elite?.id ?? -1),
    )?.actor;
    return {
      kind: "elite",
      eliteKind: state.encounter.eliteKind,
      hp: eliteActor?.hp ?? 0,
      maxHp: eliteActor?.maxHp ?? 0,
      phase:
        state.elite?.kind === "bully"
          ? state.elite.phase
          : state.elite?.kind === "roller"
            ? state.elite.stopTicksRemaining > 0
              ? "stopped"
              : "rolling"
            : "approach",
    };
  }
  if (state.roomType === "boss" && state.encounter.kind === "boss") {
    const bossActor = state.enemies.find(
      (enemy) => enemy.actor.kind === "long_night" || enemy.actor.id === (state.boss?.id ?? -1),
    )?.actor;
    return {
      kind: "boss",
      bossKind: state.encounter.bossKind,
      hp: bossActor?.hp ?? 0,
      maxHp: bossActor?.maxHp ?? 0,
      phase: state.boss?.hpPhase ?? 1,
      fsmPhase: state.boss?.fsmPhase ?? "approach",
    };
  }
  if (state.roomType === "puzzle_ember" && state.puzzle?.kind === "ember") {
    const puzzle = state.puzzle;
    return {
      kind: "ember",
      solved: puzzle.solved,
      sockets: puzzle.sockets.map((socket) => ({
        id: socket.id,
        x: socket.x,
        z: socket.z,
        glyph: socket.glyph,
        delivered: socket.delivered,
      })),
      embers: puzzle.embers.map((ember) => ({
        id: ember.id,
        x: ember.x,
        z: ember.z,
        carrierId: ember.carrierId ?? -1,
        socketId: ember.socketId,
        glyph: ember.glyph,
        pickupLockTicks: ember.pickupLockTicks,
        rollTicksRemaining: ember.rollTicksRemaining,
      })),
    };
  }
  if (state.roomType === "puzzle_rune" && state.puzzle?.kind === "rune") {
    const puzzle = state.puzzle;
    return {
      kind: "rune",
      seq: puzzle.sequence,
      activeIndex: puzzle.activeIndex,
      solved: puzzle.solved,
      pads: puzzle.pads.map((pad) => ({
        x: pad.x,
        z: pad.z,
        glyph: pad.glyph,
        lit: pad.lit,
        occupancyTicks: pad.occupancyTicks,
      })),
    };
  }
  const hearth = state.hearth;
  const totalTicks =
    state.encounter.kind === "defend" ? state.encounter.durationTicks : state.defendTimerTicks;
  return {
    kind: "defend",
    timerTicks: state.defendTimerTicks,
    timerTotalTicks: totalTicks,
    hearthHp: hearth?.hp ?? 0,
    hearthMaxHp: hearth?.maxHp ?? 0,
    hearthX: hearth?.x ?? 0,
    hearthZ: hearth?.z ?? 0,
  };
}

export function roomHasPendingOrEnemies(state: RoomState): boolean {
  return aliveEnemyCount(state) > 0 || pendingEnemyCount(state) > 0;
}

export function isPlayerStatusTargetable(status: ActorStatus): boolean {
  return status === "up";
}

export type { EncounterSpec };
