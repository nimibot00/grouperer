import type { PlayerStats } from "@grouperer/protocol";
import { CRAWL_SPEED_MULT, DT, resolveStatic, stepPlayer, updateBrace } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import { createCombatActor } from "../actors.js";
import type { EnemyBrain } from "../ai/enemyAi.js";
import { createEnemyBrain, stepEnemyAi } from "../ai/enemyAi.js";
import {
  ATTACK_WAVE_BEAT_TICKS,
  BLEEDOUT_TICKS,
  DOORSTOP_REDUCTION_PER_TIER,
  MAX_ACTIVE_ENEMIES,
  REVIVE_ANCHOR_RADIUS,
  REVIVE_IFRAMES_TICKS,
  REVIVE_RADIUS,
  REVIVE_RECHANNEL_LOCK_TICKS,
  ROOM_CLEARED_TICKS,
  ROOM_FAILED_TICKS,
  ROOM_INTRO_TICKS,
  RUNE_PAD_OCCUPANCY_TICKS,
  RUNE_PAD_RADIUS,
  SPAWN_IFRAMES_TICKS,
  SPAWN_TELEGRAPH_TICKS,
} from "../balance.js";
import { stepFireCooldown } from "../combat/fire.js";
import { recordEnemyHistory } from "../combat/history.js";
import { resolveVolley } from "../combat/hitscan.js";
import type { EnemyProjectile } from "../combat/projectiles.js";
import { stepEnemyProjectiles } from "../combat/projectiles.js";
import { reviveTicksFor } from "../content/boons.js";
import type { EnemyKindForContent } from "../content/enemyKinds.js";
import type { TeamModifiers } from "../content/modifiers.js";
import type { GameEvent } from "../events.js";
import type { EnemyCounts } from "../generators/encounter.js";
import { PACK_BATCH_ORDER, packSize } from "../generators/encounter.js";
import { roundHalfUp } from "../math.js";
import { decayKnockback, resolveActorCollisions } from "../physics/collision.js";
import type { ActiveDash } from "../physics/shove.js";
import { advanceLaunches, applyDashShoves, resolveLaunchedContacts } from "../physics/shove.js";
import { creditEvents } from "../stats.js";
import { applyRoomClearRecovery } from "./recovery.js";
import type {
  PendingSpawn,
  RoomEnemyState,
  RoomFailureReason,
  RoomInputs,
  RoomPlayerState,
  RoomState,
  RoomStepResult,
} from "./types.js";
import { neutralInput } from "./types.js";

function cloneStats(players: RoomState["stats"]["players"]): Record<number, PlayerStats> {
  const out: Record<number, PlayerStats> = {};
  for (const [key, value] of Object.entries(players)) {
    out[Number(key)] = { ...value };
  }
  return out;
}

function freezeCounts(counts: EnemyCounts): EnemyCounts {
  return Object.freeze({
    gloomling: counts.gloomling,
    skitter: counts.skitter,
    spitter: counts.spitter,
    bulwark: counts.bulwark,
  });
}

function doorstopTierFor(modifiers: TeamModifiers): number {
  return Math.max(
    0,
    Math.min(2, Math.round((1 - modifiers.bracedDamageTakenMult) / DOORSTOP_REDUCTION_PER_TIER)),
  );
}

function stepIntro(state: RoomState): RoomStepResult {
  const events: GameEvent[] = [];
  const phaseTicks = state.phaseTicks + 1;
  const tick = state.tick + 1;
  if (phaseTicks < ROOM_INTRO_TICKS) {
    return { state: { ...state, phaseTicks, tick }, events };
  }
  const players = state.players.map((player) =>
    player.actor.status === "up"
      ? {
          ...player,
          actor: {
            ...player.actor,
            invulnerableTicks: Math.max(player.actor.invulnerableTicks, SPAWN_IFRAMES_TICKS),
          },
        }
      : { ...player },
  );
  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    events.push({
      type: "wave_start",
      waveIndex: 0,
      wavesTotal: state.encounter.waves.length,
    });
  }
  return {
    state: {
      ...state,
      players,
      phase: "active",
      phaseTicks: 0,
      tick,
      activeTick: 0,
      activeStartTick: tick,
      waveStartTick: 0,
      waveIndex: 0,
      waveBatchCursor: 0,
      waveBeatRemaining: null,
    },
    events,
  };
}

function stepTerminal(state: RoomState): RoomStepResult {
  if (state.done) return { state, events: [] };
  const limit = state.phase === "cleared" ? ROOM_CLEARED_TICKS : ROOM_FAILED_TICKS;
  const phaseTicks = state.phaseTicks + 1;
  return {
    state: {
      ...state,
      phaseTicks,
      done: phaseTicks >= limit,
      tick: state.tick + 1,
    },
    events: [],
  };
}

function stepActive(state: RoomState, inputs: RoomInputs): RoomStepResult {
  const modifiers = state.modifiers;
  const geometry = state.geometry;
  const doorstopTier = doorstopTierFor(modifiers);
  const reviveChannelTicks = reviveTicksFor(modifiers);
  const t = state.activeTick;
  const events: GameEvent[] = [];

  const players: RoomPlayerState[] = state.players.map((player) => ({
    ...player,
    sim: { ...player.sim },
  }));
  const playersById = new Map<number, RoomPlayerState>(players.map((p) => [p.id, p]));
  const actors = new Map<number, CombatActor>();
  for (const player of players) actors.set(player.id, player.actor);
  const brains = new Map<number, EnemyBrain>();
  for (const enemy of state.enemies) {
    actors.set(enemy.actor.id, enemy.actor);
    brains.set(enemy.brain.id, enemy.brain);
  }
  let projectiles: EnemyProjectile[] = [...state.projectiles];
  let hearth = state.hearth;
  let pending: PendingSpawn[] = state.pendingSpawns.map((entry) => ({ ...entry }));
  const hitKeys = new Set(state.hitKeys);
  const reviveProgress = new Map<number, number>();
  for (const [key, value] of Object.entries(state.reviveProgress)) {
    reviveProgress.set(Number(key), value);
  }
  const statsPlayers = cloneStats(state.stats.players);
  const statsTeam = { ...state.stats.team };
  let nextEnemyId = state.nextEnemyId;
  let nextProjectileId = state.nextProjectileId;
  let enemyHistory = state.enemyHistory;
  let waveIndex = state.waveIndex;
  let waveStartTick = state.waveStartTick;
  let waveBatchCursor = state.waveBatchCursor;
  let waveBeatRemaining = state.waveBeatRemaining;
  let defendTimerTicks = state.defendTimerTicks;
  let defendBatchCursor = state.defendBatchCursor;
  let puzzleBatchCursor = state.puzzleBatchCursor;
  let puzzle = state.puzzle;

  const sortedActors = (): CombatActor[] => [...actors.values()].sort((a, b) => a.id - b.id);
  const setActor = (actor: CombatActor): void => {
    actors.set(actor.id, actor);
    const player = playersById.get(actor.id);
    if (player) player.actor = actor;
  };
  const setActors = (list: readonly CombatActor[]): void => {
    for (const actor of list) setActor(actor);
  };
  const syncPlayerPositions = (): void => {
    for (const player of players) {
      const actor = actors.get(player.id);
      if (!actor) continue;
      player.actor = actor;
      if (actor.x !== player.sim.x || actor.z !== player.sim.z) {
        player.sim = { ...player.sim, x: actor.x, z: actor.z };
      }
    }
  };
  const liveEnemies = (): RoomEnemyState[] => {
    const list: RoomEnemyState[] = [];
    for (const actor of sortedActors()) {
      if (actor.faction !== "enemy" || actor.status !== "up") continue;
      const brain = brains.get(actor.id);
      if (!brain) continue;
      list.push({ actor, brain });
    }
    return list;
  };
  const buildState = (patch: Partial<RoomState> = {}): RoomState => ({
    ...state,
    players: [...players].sort((a, b) => a.id - b.id),
    enemies: liveEnemies(),
    projectiles,
    hearth,
    defendTimerTicks,
    defendBatchCursor,
    puzzleBatchCursor,
    puzzle,
    pendingSpawns: pending,
    waveIndex,
    waveStartTick,
    waveBatchCursor,
    waveBeatRemaining,
    nextEnemyId,
    nextProjectileId,
    enemyHistory,
    hitKeys: [...hitKeys],
    reviveProgress: Object.fromEntries(reviveProgress.entries()),
    stats: { players: statsPlayers, team: statsTeam },
    ...patch,
  });
  const credit = (): void => {
    creditEvents(statsPlayers, statsTeam, events);
  };
  const failRoom = (reason: RoomFailureReason): RoomStepResult => {
    events.push({ type: "room_failed", reason, tick: state.tick });
    credit();
    return {
      state: buildState({
        phase: "failed",
        phaseTicks: 0,
        failureReason: reason,
        tick: state.tick + 1,
        activeTick: t + 1,
        done: false,
      }),
      events,
    };
  };
  const enterCleared = (): RoomStepResult => {
    const recovered = applyRoomClearRecovery(players, state.layout, modifiers);
    pending = [];
    projectiles = [];
    reviveProgress.clear();
    events.push({ type: "room_clear", roomType: state.roomType, tick: state.tick });
    credit();
    return {
      state: buildState({
        players: recovered,
        enemies: [],
        projectiles: [],
        pendingSpawns: [],
        reviveProgress: {},
        hitKeys: [],
        phase: "cleared",
        phaseTicks: 0,
        failureReason: null,
        tick: state.tick + 1,
        activeTick: t + 1,
        done: false,
      }),
      events,
    };
  };

  // 1. Hard active-tick cap.
  if (t >= state.maxActiveTicks) {
    return failRoom("time_cap");
  }

  // 2. Defend timer ticks down first; reaching zero clears immediately (no further damage).
  if (state.roomType === "defend") {
    defendTimerTicks = Math.max(0, defendTimerTicks - 1);
    if (defendTimerTicks <= 0) {
      return enterCleared();
    }
  }

  // 3. Attack wave beat / next wave start.
  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    if (waveBeatRemaining !== null) {
      waveBeatRemaining -= 1;
      if (waveBeatRemaining <= 0) {
        waveBeatRemaining = null;
        const nextIndex = waveIndex + 1;
        if (nextIndex < state.encounter.waves.length) {
          waveIndex = nextIndex;
          waveStartTick = t;
          waveBatchCursor = 0;
          events.push({
            type: "wave_start",
            waveIndex,
            wavesTotal: state.encounter.waves.length,
          });
        }
      }
    }
  }

  // 4. Spawn telegraphs due this tick and materialize ready pending spawns.
  const emitTelegraph = (
    portal: number,
    enemies: EnemyCounts,
    focus: "hearth" | "players" | null,
    endTick: number,
  ): void => {
    const point = state.layout.portals[portal] ?? { x: 0, z: 0 };
    events.push({
      type: "spawn_telegraph",
      portal,
      x: point.x,
      z: point.z,
      endTick,
      count: packSize(enemies),
    });
    pending.push({
      portal,
      enemies: freezeCounts(enemies),
      readyTick: t + SPAWN_TELEGRAPH_TICKS,
      focus,
    });
  };

  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    const wave = state.encounter.waves[waveIndex];
    if (wave) {
      while (waveBatchCursor < wave.batches.length) {
        const batch = wave.batches[waveBatchCursor];
        if (!batch) break;
        if (waveStartTick + batch.atTick > t) break;
        emitTelegraph(batch.portal, batch.enemies, null, t + SPAWN_TELEGRAPH_TICKS);
        waveBatchCursor += 1;
      }
    }
  } else if (state.roomType === "defend" && state.encounter.kind === "defend") {
    while (defendBatchCursor < state.encounter.batches.length) {
      const batch = state.encounter.batches[defendBatchCursor];
      if (!batch) break;
      if (batch.atTick > t) break;
      emitTelegraph(batch.portal, batch.enemies, batch.focus, t + SPAWN_TELEGRAPH_TICKS);
      defendBatchCursor += 1;
    }
  } else if (state.roomType === "puzzle_rune" && state.encounter.kind === "puzzle_harass") {
    while (puzzleBatchCursor < state.encounter.batches.length) {
      const batch = state.encounter.batches[puzzleBatchCursor];
      if (!batch) break;
      if (batch.atTick > t) break;
      emitTelegraph(batch.portal, batch.enemies, null, t + SPAWN_TELEGRAPH_TICKS);
      puzzleBatchCursor += 1;
    }
  }

  const activeEnemyCap =
    state.roomType === "puzzle_rune" && state.encounter.kind === "puzzle_harass"
      ? state.encounter.maxActive
      : MAX_ACTIVE_ENEMIES;
  let activeEnemyCount = sortedActors().filter(
    (actor) => actor.faction === "enemy" && actor.status === "up",
  ).length;
  const stillPending: PendingSpawn[] = [];
  for (const entry of pending) {
    if (entry.readyTick > t) {
      stillPending.push(entry);
      continue;
    }
    const remaining: Record<EnemyKindForContent, number> = {
      gloomling: entry.enemies.gloomling,
      skitter: entry.enemies.skitter,
      spitter: entry.enemies.spitter,
      bulwark: entry.enemies.bulwark,
    };
    let remainingTotal = packSize(entry.enemies);
    while (remainingTotal > 0 && activeEnemyCount < activeEnemyCap) {
      let kind: EnemyKindForContent | null = null;
      for (const candidate of PACK_BATCH_ORDER) {
        if (remaining[candidate] > 0) {
          kind = candidate;
          break;
        }
      }
      if (kind === null) break;
      remaining[kind] -= 1;
      remainingTotal -= 1;
      activeEnemyCount += 1;
      const portalPoint = state.layout.portals[entry.portal] ?? { x: 0, z: 0 };
      const id = nextEnemyId;
      nextEnemyId += 1;
      const actor = createCombatActor({ id, kind, x: portalPoint.x, z: portalPoint.z });
      const clamped = resolveStatic(actor.x, actor.z, actor.radius, geometry);
      const placed: CombatActor = { ...actor, x: clamped.x, z: clamped.z };
      const focus: "players" | "hearth" =
        state.roomType === "defend"
          ? kind === "skitter"
            ? "hearth"
            : (entry.focus ?? "players")
          : "players";
      const brain = createEnemyBrain(id, { focus });
      actors.set(id, placed);
      brains.set(id, brain);
      events.push({
        type: "spawn",
        enemyId: id,
        kind,
        x: placed.x,
        z: placed.z,
        portal: entry.portal,
      });
    }
    if (remainingTotal > 0) {
      stillPending.push({ ...entry, enemies: freezeCounts(remaining) });
    }
  }
  pending = stillPending;

  const initialStatus = new Map<number, CombatActor["status"]>();
  const initialHp = new Map<number, number>();
  const startPositions = new Map<number, { x: number; z: number }>();
  for (const actor of sortedActors()) startPositions.set(actor.id, { x: actor.x, z: actor.z });
  for (const player of players) {
    initialStatus.set(player.id, player.actor.status);
    initialHp.set(player.id, player.actor.hp);
  }

  // 5. Player movement / dash through the shared sim step.
  const dashingThisTick = new Map<number, boolean>();
  const inputMagnitudes = new Map<number, number>();
  const activeDashes: ActiveDash[] = [];
  for (const player of players) {
    const actor = actors.get(player.id);
    if (!actor) continue;
    dashingThisTick.set(player.id, false);
    const input = inputs.get(player.id) ?? neutralInput(t);
    inputMagnitudes.set(player.id, Math.hypot(input.moveX, input.moveY));
    if (actor.status === "out") continue;
    const standing = actor.status === "up";
    const wasDashing = player.sim.dashTicksRemaining > 0;
    const dashInvulnBefore = player.sim.dashIFrameTicksRemaining > 0;
    const step = stepPlayer(
      player.sim,
      {
        moveX: standing ? input.moveX : 0,
        moveZ: standing ? input.moveY : 0,
        aimX: input.aimX,
        aimZ: input.aimY,
        dash: standing && input.dash,
      },
      geometry,
      { moveSpeedMult: standing ? modifiers.moveSpeedMult : CRAWL_SPEED_MULT, carryEmber: false },
    );
    player.sim = step.state;
    if (step.startedDash) {
      player.dashId += 1;
      player.wallBonkedDashId = 0;
      events.push({
        type: "dash",
        playerId: player.id,
        x: step.state.x,
        z: step.state.z,
        dirX: step.state.dashDirX,
        dirZ: step.state.dashDirZ,
      });
    }
    const dashing = wasDashing || step.startedDash;
    dashingThisTick.set(player.id, dashing);
    if (dashing && step.hitStatic && player.wallBonkedDashId !== player.dashId) {
      player.wallBonkedDashId = player.dashId;
      events.push({ type: "wall_bonk", playerId: player.id });
    }
    if (dashing) {
      const len = Math.hypot(player.sim.dashDirX, player.sim.dashDirZ);
      const dirX = len > 1e-9 ? player.sim.dashDirX / len : actor.facingX;
      const dirZ = len > 1e-9 ? player.sim.dashDirZ / len : actor.facingZ;
      activeDashes.push({
        playerId: player.id,
        dashId: player.dashId,
        dirX,
        dirZ,
        shoveDamageMult: modifiers.shoveDamageMult,
        shoveForceMult: modifiers.shoveForceMult,
      });
    }
    const dashInvuln = dashInvulnBefore || step.startedDash;
    setActor({
      ...actor,
      x: player.sim.x,
      z: player.sim.z,
      facingX: player.sim.facingX,
      facingZ: player.sim.facingZ,
      invulnerableTicks: Math.max(actor.invulnerableTicks, dashInvuln ? 1 : 0),
    });
  }

  // 6. Knockback movement + decay for every solid actor.
  for (const actor of sortedActors()) {
    if (!actor.solid) continue;
    if (actor.kbX === 0 && actor.kbZ === 0) continue;
    const nx = actor.x + actor.kbX * DT;
    const nz = actor.z + actor.kbZ * DT;
    const clamped = resolveStatic(nx, nz, actor.radius, geometry);
    const moved: CombatActor = { ...actor, x: clamped.x, z: clamped.z };
    const decayed = decayKnockback(moved);
    setActor(decayed);
    const player = playersById.get(actor.id);
    if (player) player.sim = { ...player.sim, x: decayed.x, z: decayed.z };
  }

  // 7. Launched contacts, launch timers, dash-shoves.
  const pinball = resolveLaunchedContacts(sortedActors());
  setActors(pinball.actors);
  events.push(...pinball.events);
  setActors(advanceLaunches(sortedActors()));
  if (activeDashes.length > 0) {
    const shove = applyDashShoves(sortedActors(), activeDashes, hitKeys);
    setActors(shove.actors);
    for (const key of shove.newHitKeys) hitKeys.add(key);
    events.push(...shove.events);
  }
  syncPlayerPositions();

  // 8. Brace update using tick displacement, then 3-pass actor collisions.
  for (const player of players) {
    const actor = actors.get(player.id);
    if (actor?.status !== "up") continue;
    const start = startPositions.get(player.id) ?? { x: actor.x, z: actor.z };
    const speed = Math.hypot(actor.x - start.x, actor.z - start.z) / DT;
    const inputMag = inputMagnitudes.get(player.id) ?? 0;
    const brace = updateBrace(actor.braceTicks, {
      moveMagnitude: inputMag,
      speed,
      dashing: dashingThisTick.get(player.id) === true,
      canBrace: true,
    });
    setActor({ ...actor, braceTicks: brace.ticks });
  }
  setActors(resolveActorCollisions(sortedActors(), geometry));
  syncPlayerPositions();

  // 9. Record enemy history, then resolve player firing volleys.
  enemyHistory = recordEnemyHistory(enemyHistory, t, sortedActors());
  for (const player of players) {
    const actor = actors.get(player.id);
    if (!actor) continue;
    const input = inputs.get(player.id) ?? neutralInput(t);
    const standing = actor.status === "up";
    const canFire =
      standing && player.sim.dashTicksRemaining === 0 && dashingThisTick.get(player.id) !== true;
    const fired = stepFireCooldown({
      cooldown: player.fireCooldown,
      canFire,
      fire: standing && input.fire,
      interval: modifiers.fireInterval,
    });
    player.fireCooldown = fired.cooldown;
    if (!fired.fires) continue;
    const volley = resolveVolley({
      actors: sortedActors(),
      geometry,
      tick: t,
      shooterId: player.id,
      aimX: input.aimX,
      aimZ: input.aimY,
      facingX: actor.facingX,
      facingZ: actor.facingZ,
      viewTick: input.viewTick,
      history: enemyHistory,
      modifiers,
    });
    setActors(volley.actors);
    events.push(...volley.events);
  }
  syncPlayerPositions();

  // 10. Existing enemy projectiles step (new orbs spawn during AI below).
  const projectileStep = stepEnemyProjectiles({
    projectiles,
    actors: sortedActors(),
    geometry,
    hearth,
    doorstopTier,
  });
  projectiles = projectileStep.projectiles;
  setActors(projectileStep.actors);
  hearth = projectileStep.hearth;
  events.push(...projectileStep.events);
  syncPlayerPositions();

  // 11. Enemy AI: movement, windups, melee/slam damage, orb spawns.
  const aiResult = stepEnemyAi({
    actors: sortedActors(),
    brains: [...brains.values()].sort((a, b) => a.id - b.id),
    geometry,
    tick: t,
    hearth,
    activeProjectileCount: projectiles.length,
    nextProjectileId,
    doorstopTier,
  });
  setActors(aiResult.actors);
  for (const brain of aiResult.brains) {
    if (actors.has(brain.id)) brains.set(brain.id, brain);
  }
  hearth = aiResult.hearth;
  events.push(...aiResult.events);
  projectiles.push(...aiResult.projectileSpawns);
  nextProjectileId = aiResult.nextProjectileId;
  syncPlayerPositions();

  // 12. Resolve collisions after enemy movement and sync positions.
  setActors(resolveActorCollisions(sortedActors(), geometry));
  syncPlayerPositions();

  // 12b. Rune Relay pads: standing occupancy for 12 ticks, ordered evaluation.
  if (state.roomType === "puzzle_rune" && puzzle !== null && !puzzle.solved) {
    const standingActors = players
      .map((player) => actors.get(player.id))
      .filter((actor): actor is CombatActor => actor?.status === "up");
    const completedIndices: number[] = [];
    let pads = puzzle.pads.map((pad, index) => {
      if (pad.lit) {
        return pad.occupancyTicks === 0 ? pad : { ...pad, occupancyTicks: 0 };
      }
      let occupied = false;
      for (const actor of standingActors) {
        if (Math.hypot(actor.x - pad.x, actor.z - pad.z) <= RUNE_PAD_RADIUS + 1e-9) {
          occupied = true;
          break;
        }
      }
      const nextOccupancy = occupied
        ? Math.min(RUNE_PAD_OCCUPANCY_TICKS, pad.occupancyTicks + 1)
        : 0;
      const completed =
        occupied &&
        pad.occupancyTicks < RUNE_PAD_OCCUPANCY_TICKS &&
        nextOccupancy >= RUNE_PAD_OCCUPANCY_TICKS;
      if (completed) completedIndices.push(index);
      return { ...pad, occupancyTicks: completed ? 0 : nextOccupancy };
    });
    let activeIndex = puzzle.activeIndex;
    let solved = false;
    for (const padIndex of completedIndices) {
      const pad = pads[padIndex];
      if (!pad) continue;
      events.push({ type: "rune_pad_complete", padIndex, glyph: pad.glyph });
      if (pad.glyph === puzzle.sequence[activeIndex]) {
        pads = pads.map((candidate, i) =>
          i === padIndex ? { ...candidate, lit: true, occupancyTicks: 0 } : candidate,
        );
        activeIndex += 1;
        if (activeIndex >= puzzle.sequence.length) {
          solved = true;
          events.push({
            type: "rune_solved",
            padsLit: pads.filter((candidate) => candidate.lit).length,
          });
          break;
        }
      } else {
        events.push({ type: "rune_error", padIndex, glyph: pad.glyph });
        activeIndex = 0;
        pads = pads.map((candidate) => ({ ...candidate, lit: false }));
      }
    }
    puzzle = {
      kind: "rune",
      sequence: puzzle.sequence,
      pads: Object.freeze(pads),
      activeIndex,
      solved,
    };
  }

  // 13. Damage bookkeeping: downed transitions, re-channel locks, bleed-out, i-frame decay.
  for (const player of players) {
    const actor = actors.get(player.id);
    if (!actor) continue;
    const startStatus = initialStatus.get(player.id) ?? actor.status;
    const startHp = initialHp.get(player.id) ?? actor.hp;
    if (startStatus === "up" && actor.status === "downed") {
      player.bleedoutTicks = BLEEDOUT_TICKS;
      player.reviveAnchor = null;
      player.rechannelLock = 0;
      reviveProgress.delete(player.id);
      events.push({ type: "downed", playerId: player.id, x: actor.x, z: actor.z });
    }
    if (actor.hp < startHp) {
      player.rechannelLock = REVIVE_RECHANNEL_LOCK_TICKS;
      player.reviveAnchor = null;
    }
  }

  // 14. Revive channels (nearest downed ally within 2.2 u, anchor 0.4 u, no stacking).
  const contributors = new Map<number, number[]>();
  for (const player of players) {
    const actor = actors.get(player.id);
    if (actor?.status !== "up" || player.rechannelLock > 0) {
      player.reviveAnchor = null;
      continue;
    }
    const input = inputs.get(player.id) ?? neutralInput(t);
    if (!input.interact) {
      player.reviveAnchor = null;
      continue;
    }
    let target: CombatActor | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const candidate of sortedActors()) {
      if (candidate.faction !== "player" || candidate.status !== "downed") continue;
      const dist = Math.hypot(candidate.x - actor.x, candidate.z - actor.z);
      if (dist > REVIVE_RADIUS + 1e-9) continue;
      if (dist < bestDist || (dist === bestDist && target !== null && candidate.id < target.id)) {
        target = candidate;
        bestDist = dist;
      }
    }
    if (target === null) {
      player.reviveAnchor = null;
      continue;
    }
    if (player.reviveAnchor !== null && player.reviveAnchor.targetId !== target.id) {
      player.reviveAnchor = null;
    }
    if (player.reviveAnchor === null) {
      player.reviveAnchor = { targetId: target.id, x: actor.x, z: actor.z };
    }
    const anchor = player.reviveAnchor;
    if (anchor === null) continue;
    const withinAnchor =
      Math.hypot(actor.x - anchor.x, actor.z - anchor.z) <= REVIVE_ANCHOR_RADIUS + 1e-9;
    if (!withinAnchor) continue;
    const list = contributors.get(target.id) ?? [];
    list.push(player.id);
    contributors.set(target.id, list);
  }
  for (const actor of sortedActors()) {
    if (actor.faction !== "player" || actor.status !== "downed") continue;
    const helpers = contributors.get(actor.id) ?? [];
    if (helpers.length === 0) {
      reviveProgress.set(actor.id, 0);
      continue;
    }
    const progress = (reviveProgress.get(actor.id) ?? 0) + 1;
    if (progress < reviveChannelTicks) {
      reviveProgress.set(actor.id, progress);
      continue;
    }
    reviveProgress.delete(actor.id);
    const targetPlayer = playersById.get(actor.id);
    const revivedHp = Math.max(1, roundHalfUp(actor.maxHp * modifiers.reviveHpPct));
    const revived: CombatActor = {
      ...actor,
      hp: revivedHp,
      status: "up",
      solid: true,
      invulnerableTicks: Math.max(actor.invulnerableTicks, REVIVE_IFRAMES_TICKS),
      braceTicks: 0,
      kbX: actor.kbX,
      kbZ: actor.kbZ,
    };
    setActor(revived);
    if (targetPlayer) {
      targetPlayer.bleedoutTicks = 0;
      targetPlayer.reviveAnchor = null;
      targetPlayer.rechannelLock = 0;
    }
    const reviverId = Math.min(...helpers);
    events.push({
      type: "revive_complete",
      reviverId,
      targetId: actor.id,
      x: actor.x,
      z: actor.z,
    });
  }

  // 15. Bleed-out, out transitions, rechannel lock decay, invulnerability decay.
  for (const player of players) {
    let actor = actors.get(player.id);
    if (!actor) continue;
    const startStatus = initialStatus.get(player.id) ?? actor.status;
    if (actor.status === "downed" && startStatus === "downed") {
      player.bleedoutTicks = Math.max(0, player.bleedoutTicks - 1);
      if (player.bleedoutTicks <= 0) {
        actor = {
          ...actor,
          status: "out",
          solid: false,
          hp: 0,
          invulnerableTicks: 0,
          braceTicks: 0,
        };
        setActor(actor);
        player.reviveAnchor = null;
        player.rechannelLock = 0;
        reviveProgress.delete(player.id);
        events.push({ type: "out", playerId: player.id, x: actor.x, z: actor.z });
      }
    }
    player.rechannelLock = Math.max(0, player.rechannelLock - 1);
    if (player.rechannelLock > 0 && player.reviveAnchor !== null) player.reviveAnchor = null;
    actor = actors.get(player.id);
    if (actor && actor.invulnerableTicks > 0) {
      setActor({ ...actor, invulnerableTicks: Math.max(0, actor.invulnerableTicks - 1) });
    }
  }

  // 16. Failure and clear checks.
  if (state.roomType === "defend") {
    if (hearth !== null && hearth.hp <= 0) return failRoom("hearth_destroyed");
  }
  const anyStanding = players.some((player) => actors.get(player.id)?.status === "up");
  if (!anyStanding) return failRoom("wipe");

  if (state.roomType === "attack" && state.encounter.kind === "attack") {
    const wave = state.encounter.waves[waveIndex];
    const allTelegraphed = wave !== undefined && waveBatchCursor >= wave.batches.length;
    const enemiesAlive = sortedActors().some(
      (actor) => actor.faction === "enemy" && actor.status === "up",
    );
    if (allTelegraphed && !enemiesAlive && pending.length === 0) {
      if (waveIndex >= state.encounter.waves.length - 1) {
        return enterCleared();
      }
      if (waveBeatRemaining === null) waveBeatRemaining = ATTACK_WAVE_BEAT_TICKS;
    }
  }

  if (state.roomType === "puzzle_rune" && puzzle?.solved === true) {
    return enterCleared();
  }

  credit();
  return {
    state: buildState({
      phase: "active",
      phaseTicks: 0,
      tick: state.tick + 1,
      activeTick: t + 1,
      failureReason: null,
    }),
    events,
  };
}

/**
 * Pure deterministic room tick (C6 §5, C8 §1): intro (40) → active → cleared/failed (24).
 * Attack rooms run wave schedules with a 30-tick beat between waves; Defend rooms run a
 * countdown timer and Hearth HP/clear/failure rules. Inputs/state are never mutated.
 */
export function stepRoom(state: Readonly<RoomState>, inputs: RoomInputs): RoomStepResult {
  if (state.done) return { state, events: [] };
  if (state.phase === "intro") return stepIntro(state);
  if (state.phase === "cleared" || state.phase === "failed") return stepTerminal(state);
  return stepActive(state, inputs);
}
