import type { StaticGeometry } from "@grouperer/sim";
import { PLAYER_RADIUS, resolveStatic } from "@grouperer/sim";
import type { ActorStatus, CombatActor } from "../actors.js";
import { createCombatActor } from "../actors.js";
import type { BossRuntimeState } from "../ai/bossAi.js";
import { createBossRuntime } from "../ai/bossAi.js";
import type { EliteRuntimeState } from "../ai/eliteAi.js";
import { createEliteRuntime } from "../ai/eliteAi.js";
import { createEnemyBrain } from "../ai/enemyAi.js";
import { BASE_PLAYER_HP, BLEEDOUT_TICKS, EMBER_START_RIM_RADIUS } from "../balance.js";
import { createEnemyHistory } from "../combat/history.js";
import type { OwnedBoons } from "../content/boons.js";
import { computeTeamModifiers } from "../content/boons.js";
import { THE_LONG_NIGHT_CONFIG } from "../content/boss.js";
import { ELITE_CONFIGS, scaleBossHp } from "../content/elites.js";
import { fastBalance } from "../content/fastBalance.js";
import type {
  AttackEncounterSpec,
  BossEncounterSpec,
  DefendEncounterSpec,
  EliteEncounterSpec,
  EncounterSpec,
  PuzzleHarassEncounterSpec,
} from "../generators/encounter.js";
import type { LayoutSpec, PuzzleSpec } from "../generators/roomTypes.js";
import { createHearth } from "../hearth.js";
import { rngForStream } from "../rng.js";
import { createPlayerStatsBook, createTeamStatsBook } from "../stats.js";
import {
  type EmberRoomState,
  MAX_ROOM_ACTIVE_TICKS,
  type PuzzleRoomState,
  type RoomEnemyState,
  type RoomPlayerState,
  type RoomScriptType,
  type RoomState,
} from "./types.js";

export interface RoomPlayerInit {
  readonly id: number;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly status?: ActorStatus;
  readonly facingX?: number;
  readonly facingZ?: number;
}

export interface CreateRoomStateOptions {
  readonly runSeed: string;
  readonly nodeId: string;
  readonly roomType: RoomScriptType;
  readonly depth: number;
  readonly layout: LayoutSpec;
  readonly encounter: EncounterSpec;
  /** Required for puzzle rooms (rune currently; ember with F-026). */
  readonly puzzle?: PuzzleSpec;
  /** Players in roster-slot order (slot 0 uses playerSpawns[0]). */
  readonly players: readonly RoomPlayerInit[];
  readonly boons?: OwnedBoons;
  readonly maxActiveTicks?: number;
}

export function buildRoomGeometry(layout: LayoutSpec): StaticGeometry {
  return {
    bounds: { halfW: layout.halfW, halfD: layout.halfD },
    circles: layout.staticCircles.map((circle) => ({ x: circle.x, z: circle.z, r: circle.r })),
  };
}

export function createRoomState(options: CreateRoomStateOptions): RoomState {
  if (typeof options.runSeed !== "string" || options.runSeed.length === 0) {
    throw new RangeError("runSeed must be a non-empty string");
  }
  if (typeof options.nodeId !== "string") throw new RangeError("nodeId must be a string");
  if (!Number.isInteger(options.depth) || options.depth < 1 || options.depth > 6) {
    throw new RangeError("depth must be an integer 1-6");
  }
  if (
    options.roomType !== "attack" &&
    options.roomType !== "defend" &&
    options.roomType !== "puzzle_rune" &&
    options.roomType !== "puzzle_ember" &&
    options.roomType !== "elite" &&
    options.roomType !== "boss"
  ) {
    throw new RangeError(`unsupported room script type ${String(options.roomType)}`);
  }
  if (options.roomType === "elite") {
    if (options.depth !== 5) throw new RangeError("elite rooms require depth 5");
  } else if (options.roomType === "boss") {
    if (options.depth !== 6) throw new RangeError("boss rooms require depth 6");
  } else if (options.depth < 1 || options.depth > 4) {
    throw new RangeError("normal rooms require depth 1-4");
  }
  if (options.players.length < 1 || options.players.length > 4) {
    throw new RangeError("room requires 1-4 players");
  }
  const ids = new Set<number>();
  for (const player of options.players) {
    if (!Number.isInteger(player.id) || player.id < 1 || player.id > 4) {
      throw new RangeError(`player id must be 1-4, got ${player.id}`);
    }
    if (ids.has(player.id)) throw new RangeError(`duplicate player id ${player.id}`);
    ids.add(player.id);
  }
  if (options.roomType === "attack" && options.encounter.kind !== "attack") {
    throw new RangeError("attack room requires an attack encounter");
  }
  if (options.roomType === "defend" && options.encounter.kind !== "defend") {
    throw new RangeError("defend room requires a defend encounter");
  }
  if (
    (options.roomType === "puzzle_rune" || options.roomType === "puzzle_ember") &&
    options.encounter.kind !== "puzzle_harass"
  ) {
    throw new RangeError(`${options.roomType} room requires a puzzle_harass encounter`);
  }
  if (options.roomType === "puzzle_rune" && options.puzzle?.kind !== "rune") {
    throw new RangeError("puzzle rune room requires a rune puzzle spec");
  }
  if (options.roomType === "puzzle_ember" && options.puzzle?.kind !== "ember") {
    throw new RangeError("puzzle ember room requires an ember puzzle spec");
  }
  if (options.roomType === "elite" && options.encounter.kind !== "elite") {
    throw new RangeError("elite room requires an elite encounter");
  }
  if (options.roomType === "boss" && options.encounter.kind !== "boss") {
    throw new RangeError("boss room requires a boss encounter");
  }
  if (
    (options.roomType === "elite" || options.roomType === "boss") &&
    options.layout.bossSpawn === undefined
  ) {
    throw new RangeError(`${options.roomType} room layout requires bossSpawn`);
  }
  const maxActiveTicks = options.maxActiveTicks ?? MAX_ROOM_ACTIVE_TICKS;
  if (!Number.isInteger(maxActiveTicks) || maxActiveTicks < 0) {
    throw new RangeError("maxActiveTicks must be a non-negative integer");
  }
  const modifiers = computeTeamModifiers(options.boons ?? {});
  const geometry = buildRoomGeometry(options.layout);
  const portalCount = options.layout.portals.length;
  const checkBatchPortals = (portals: readonly number[]): void => {
    for (const portal of portals) {
      if (portal < 0 || portal >= portalCount) {
        throw new RangeError(`encounter references portal ${portal} but layout has ${portalCount}`);
      }
    }
  };
  if (options.encounter.kind === "attack") {
    for (const wave of options.encounter.waves) {
      for (const batch of wave.batches) checkBatchPortals([batch.portal]);
    }
  } else if (options.encounter.kind === "defend" || options.encounter.kind === "puzzle_harass") {
    for (const batch of options.encounter.batches) checkBatchPortals([batch.portal]);
  } else if (options.encounter.kind !== "elite" && options.encounter.kind !== "boss") {
    throw new RangeError("unsupported encounter kind for room script");
  }

  const players: RoomPlayerState[] = options.players
    .map((init, slot): RoomPlayerState => {
      const status: ActorStatus = init.status ?? "up";
      const maxHp = init.maxHp ?? BASE_PLAYER_HP + modifiers.bonusMaxHp;
      const hp = init.hp ?? (status === "up" ? maxHp : 0);
      const spawn = options.layout.playerSpawns[slot] ?? { x: 0, z: 0 };
      const start = resolveStatic(spawn.x, spawn.z, PLAYER_RADIUS, geometry);
      const facingX = init.facingX ?? 0;
      const facingZ = init.facingZ ?? -1;
      const actor: CombatActor = createCombatActor({
        id: init.id,
        kind: "player",
        x: start.x,
        z: start.z,
        hp,
        maxHp,
        status,
        facingX,
        facingZ,
      });
      return {
        id: init.id,
        slot,
        actor,
        sim: {
          x: start.x,
          z: start.z,
          facingX,
          facingZ,
          dashTicksRemaining: 0,
          dashIFrameTicksRemaining: 0,
          dashCooldownTicks: 0,
          dashDirX: 0,
          dashDirZ: -1,
        },
        fireCooldown: 0,
        reviveAnchor: null,
        rechannelLock: 0,
        bleedoutTicks: status === "downed" ? BLEEDOUT_TICKS : 0,
        dashId: 0,
        wallBonkedDashId: 0,
      };
    })
    .sort((a, b) => a.id - b.id);

  let hearth = null as RoomState["hearth"];
  if (options.roomType === "defend") {
    if (!options.layout.hearth) throw new Error("defend layout is missing its hearth");
    hearth = createHearth(options.layout.hearth.x, options.layout.hearth.z);
  }
  const encounter:
    | AttackEncounterSpec
    | DefendEncounterSpec
    | PuzzleHarassEncounterSpec
    | EliteEncounterSpec
    | BossEncounterSpec = options.encounter;

  let puzzle: PuzzleRoomState | null = null;
  if (options.roomType === "puzzle_rune" && options.puzzle?.kind === "rune") {
    puzzle = {
      kind: "rune",
      sequence: Object.freeze([...options.puzzle.sequence]),
      pads: Object.freeze(
        options.puzzle.pads.map((pad) =>
          Object.freeze({
            x: pad.x,
            z: pad.z,
            glyph: pad.glyph,
            lit: false,
            occupancyTicks: 0,
          }),
        ),
      ),
      activeIndex: 0,
      solved: false,
    };
  } else if (options.roomType === "puzzle_ember" && options.puzzle?.kind === "ember") {
    const brazier = Object.freeze({
      x: options.puzzle.brazier.x,
      z: options.puzzle.brazier.z,
    });
    const emberCount = Math.max(1, options.puzzle.embers.length);
    const emberPuzzle: EmberRoomState = {
      kind: "ember",
      brazier,
      sockets: Object.freeze(
        options.puzzle.sockets.map((socket) =>
          Object.freeze({
            id: socket.id,
            x: socket.x,
            z: socket.z,
            glyph: socket.glyph,
            delivered: false,
          }),
        ),
      ),
      // Embers start resting on the brazier rim (deterministic angles) so they are
      // reachable around the solid brazier collider.
      embers: Object.freeze(
        options.puzzle.embers.map((ember, index) => {
          const angle = -Math.PI / 2 + (index * Math.PI * 2) / emberCount;
          return Object.freeze({
            id: ember.id,
            socketId: ember.socketId,
            glyph: ember.glyph,
            x: brazier.x + Math.cos(angle) * EMBER_START_RIM_RADIUS,
            z: brazier.z + Math.sin(angle) * EMBER_START_RIM_RADIUS,
            carrierId: null,
            pickupLockTicks: 0,
            rollTicksRemaining: 0,
            rollDirX: 0,
            rollDirZ: 1,
          });
        }),
      ),
      solved: false,
    };
    puzzle = emberPuzzle;
  }

  const enemies: RoomEnemyState[] = [];
  let elite: EliteRuntimeState | null = null;
  let nextEnemyId = 100;
  if (options.roomType === "elite" && options.encounter.kind === "elite") {
    const eliteKind = options.encounter.eliteKind;
    const config = ELITE_CONFIGS[eliteKind];
    const spawn = options.layout.bossSpawn ?? { x: 0, z: 0 };
    const start = resolveStatic(spawn.x, spawn.z, config.radius, geometry);
    const fast = fastBalance();
    const maxHp = fast !== null ? fast.eliteHp : scaleBossHp(config.baseHp, options.players.length);
    const id = nextEnemyId;
    nextEnemyId += 1;
    let eliteState: EliteRuntimeState;
    let facingX = 0;
    let facingZ = 1;
    if (eliteKind === "roller") {
      const rng = rngForStream(options.runSeed, "cosmetic", options.nodeId);
      const ringBaseAngle = rng.range(0, Math.PI * 2);
      const heading = Math.PI / 2 + rng.range(-Math.PI / 3, Math.PI / 3);
      const dirX = Math.cos(heading);
      const dirZ = Math.sin(heading);
      facingX = dirX;
      facingZ = dirZ;
      eliteState = createEliteRuntime(eliteKind, id, {
        ringBaseAngle,
        seededDirX: dirX,
        seededDirZ: dirZ,
      });
    } else {
      eliteState = createEliteRuntime(eliteKind, id);
    }
    const actor: CombatActor = createCombatActor({
      id,
      kind: config.actorKind,
      x: start.x,
      z: start.z,
      hp: maxHp,
      maxHp,
      facingX,
      facingZ,
    });
    enemies.push({ actor, brain: createEnemyBrain(id) });
    elite = eliteState;
  }

  let boss: BossRuntimeState | null = null;
  if (options.roomType === "boss" && options.encounter.kind === "boss") {
    const config = THE_LONG_NIGHT_CONFIG;
    const spawn = options.layout.bossSpawn ?? { x: 0, z: 0 };
    const start = resolveStatic(spawn.x, spawn.z, config.radius, geometry);
    const fast = fastBalance();
    const maxHp = fast !== null ? fast.bossHp : scaleBossHp(config.baseHp, options.players.length);
    const id = nextEnemyId;
    nextEnemyId += 1;
    const actor: CombatActor = createCombatActor({
      id,
      kind: "long_night",
      x: start.x,
      z: start.z,
      hp: maxHp,
      maxHp,
      facingX: 0,
      facingZ: 1,
    });
    enemies.push({ actor, brain: createEnemyBrain(id) });
    boss = createBossRuntime(id);
  }

  return {
    seed: options.runSeed,
    nodeId: options.nodeId,
    roomType: options.roomType,
    depth: options.depth,
    layout: options.layout,
    encounter,
    geometry,
    modifiers,
    maxActiveTicks,
    phase: "intro",
    phaseTicks: 0,
    tick: 0,
    activeTick: 0,
    activeStartTick: 0,
    done: false,
    failureReason: null,
    players,
    enemies,
    projectiles: [],
    hearth,
    defendTimerTicks: encounter.kind === "defend" ? encounter.durationTicks : 0,
    defendBatchCursor: 0,
    puzzleBatchCursor: 0,
    puzzle,
    elite,
    boss,
    pendingSpawns: [],
    waveIndex: 0,
    waveStartTick: 0,
    waveBatchCursor: 0,
    waveBeatRemaining: null,
    nextEnemyId,
    nextProjectileId: 1,
    enemyHistory: createEnemyHistory(),
    hitKeys: [],
    reviveProgress: {},
    stats: {
      players: createPlayerStatsBook(players.map((p) => p.id)),
      team: createTeamStatsBook(),
    },
  };
}
