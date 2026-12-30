import type { StaticGeometry } from "@grouperer/sim";
import { DT, PLAYER_RADIUS, raycastStatic } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import { applyDamage } from "../combat/damage.js";
import type { EnemyProjectile } from "../combat/projectiles.js";
import type { EliteKind } from "../content/elites.js";
import { BIG_BULLY_CONFIG, BIG_ROLLER_CONFIG } from "../content/elites.js";
import { fastBalance } from "../content/fastBalance.js";
import type { GameEvent } from "../events.js";
import { clampKnockback } from "../physics/collision.js";

export type BullyPhase =
  | "approach"
  | "slam_windup"
  | "slam_recover"
  | "charge_windup"
  | "charging"
  | "charge_recover"
  | "stunned";

export interface BullyEliteState {
  readonly kind: "bully";
  readonly id: number;
  readonly phase: BullyPhase;
  readonly windupTicksRemaining: number;
  readonly recoverTicksRemaining: number;
  readonly stunTicksRemaining: number;
  readonly slamCooldownTicks: number;
  readonly chargeCooldownTicks: number;
  readonly targetId: number | null;
  readonly anchorX: number;
  readonly anchorZ: number;
  readonly chargeDirX: number;
  readonly chargeDirZ: number;
  readonly chargeRemainingDistance: number;
  readonly touchCooldowns: Readonly<Record<number, number>>;
}

export interface RollerEliteState {
  readonly kind: "roller";
  readonly id: number;
  readonly vx: number;
  readonly vz: number;
  readonly slowTicksRemaining: number;
  readonly ringTimerTicks: number;
  readonly stopTicksRemaining: number;
  readonly ringBaseAngle: number;
  /** Seeded unit direction toward the player half-plane used if velocity is zeroed. */
  readonly seededDirX: number;
  readonly seededDirZ: number;
  readonly touchCooldowns: Readonly<Record<number, number>>;
}

export type EliteRuntimeState = BullyEliteState | RollerEliteState;

export interface CreateEliteRuntimeOptions {
  readonly ringBaseAngle?: number;
  readonly initialVelocityX?: number;
  readonly initialVelocityZ?: number;
  readonly seededDirX?: number;
  readonly seededDirZ?: number;
}

export function createEliteRuntime(
  kind: EliteKind,
  id: number,
  options: CreateEliteRuntimeOptions = {},
): EliteRuntimeState {
  if (kind === "bully") {
    const fast = fastBalance();
    return {
      kind: "bully",
      id,
      phase: "approach",
      windupTicksRemaining: 0,
      recoverTicksRemaining: 0,
      stunTicksRemaining: 0,
      slamCooldownTicks:
        fast === null
          ? 0
          : Math.round(BIG_BULLY_CONFIG.slamCooldownTicks * fast.eliteBossTimerMult),
      chargeCooldownTicks:
        fast === null
          ? 0
          : Math.round(BIG_BULLY_CONFIG.chargeCooldownTicks * fast.eliteBossTimerMult),
      targetId: null,
      anchorX: 0,
      anchorZ: 0,
      chargeDirX: 0,
      chargeDirZ: -1,
      chargeRemainingDistance: 0,
      touchCooldowns: {},
    };
  }
  const seededDirX = options.seededDirX ?? 0;
  const seededDirZ = options.seededDirZ ?? 1;
  return {
    kind: "roller",
    id,
    vx: options.initialVelocityX ?? seededDirX * BIG_ROLLER_CONFIG.speed,
    vz: options.initialVelocityZ ?? seededDirZ * BIG_ROLLER_CONFIG.speed,
    slowTicksRemaining: 0,
    ringTimerTicks: Math.round(
      BIG_ROLLER_CONFIG.ringIntervalTicks * (fastBalance()?.eliteBossTimerMult ?? 1),
    ),
    stopTicksRemaining: 0,
    ringBaseAngle: options.ringBaseAngle ?? 0,
    seededDirX,
    seededDirZ,
    touchCooldowns: {},
  };
}

export interface EliteAiContext {
  readonly actors: readonly CombatActor[];
  readonly elite: EliteRuntimeState;
  readonly geometry: StaticGeometry;
  readonly tick: number;
  readonly activeProjectileCount: number;
  readonly nextProjectileId: number;
  readonly doorstopTier?: number;
}

export interface EliteAiResult {
  readonly actors: CombatActor[];
  readonly elite: EliteRuntimeState;
  readonly events: GameEvent[];
  readonly projectileSpawns: EnemyProjectile[];
  readonly nextProjectileId: number;
}

interface TargetInfo {
  readonly id: number;
  readonly actor: CombatActor;
}

function hypot(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function normalize(x: number, z: number): { x: number; z: number } | null {
  const len = Math.hypot(x, z);
  if (!Number.isFinite(len) || len <= 1e-9) return null;
  return { x: x / len, z: z / len };
}

function nearestStandingPlayer(
  actors: ReadonlyMap<number, CombatActor>,
  x: number,
  z: number,
): TargetInfo | null {
  let best: CombatActor | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const actor of actors.values()) {
    if (actor.faction !== "player" || actor.status !== "up" || !actor.solid) continue;
    const dist = hypot(actor.x, actor.z, x, z);
    if (dist < bestDist || (dist === bestDist && best !== null && actor.id < best.id)) {
      best = actor;
      bestDist = dist;
    }
  }
  return best === null ? null : { id: best.id, actor: best };
}

function decayCooldowns(cooldowns: Readonly<Record<number, number>>): Record<number, number> {
  const next: Record<number, number> = {};
  for (const [key, value] of Object.entries(cooldowns)) {
    if (value > 1) next[Number(key)] = value - 1;
  }
  return next;
}

function applyPlayerHit(
  target: CombatActor,
  rawDamage: number,
  doorstopTier: number,
  knockback: { x: number; z: number } | null,
  knockbackSpeed: number,
): { target: CombatActor; applied: number; doorstopBlocked: number } {
  const fast = fastBalance();
  const scaled = fast === null ? rawDamage : Math.round(rawDamage * fast.enemyDamageMult);
  const result = applyDamage(target, { rawDamage: scaled, source: "enemy", doorstopTier });
  let updated = result.target;
  const applied = result.outcome.applied;
  if (applied > 0 && knockback !== null && knockbackSpeed > 0) {
    const kb = clampKnockback(
      updated.kbX + knockback.x * knockbackSpeed,
      updated.kbZ + knockback.z * knockbackSpeed,
    );
    updated = { ...updated, kbX: kb.x, kbZ: kb.z };
  }
  return { target: updated, applied, doorstopBlocked: result.outcome.doorstopBlocked };
}

interface ChargeSegmentHit {
  readonly player: CombatActor;
  readonly t: number;
}

function firstPlayerOnChargeSegment(
  fromX: number,
  fromZ: number,
  dirX: number,
  dirZ: number,
  length: number,
  players: readonly CombatActor[],
): ChargeSegmentHit | null {
  if (length <= 1e-9) return null;
  const threshold = BIG_BULLY_CONFIG.chargeWidth / 2 + PLAYER_RADIUS;
  let best: ChargeSegmentHit | null = null;
  for (const player of players) {
    const px = player.x - fromX;
    const pz = player.z - fromZ;
    const rawT = px * dirX + pz * dirZ;
    const t = Math.max(0, Math.min(length, rawT));
    const cx = fromX + dirX * t;
    const cz = fromZ + dirZ * t;
    const dist = Math.hypot(player.x - cx, player.z - cz);
    if (dist > threshold + 1e-9) continue;
    if (best === null || t < best.t || (t === best.t && player.id < best.player.id)) {
      best = { player, t };
    }
  }
  return best;
}

function stepBully(
  actors: Map<number, CombatActor>,
  elite: BullyEliteState,
  geometry: StaticGeometry,
  tick: number,
  doorstopTier: number,
  events: GameEvent[],
): EliteRuntimeState {
  const actor = actors.get(elite.id);
  if (actor?.status !== "up" || !actor.solid) return elite;

  const standingPlayers = (): CombatActor[] =>
    [...actors.values()]
      .filter((candidate) => candidate.faction === "player" && candidate.status === "up")
      .sort((a, b) => a.id - b.id);

  let state: BullyEliteState = {
    ...elite,
    slamCooldownTicks: Math.max(0, elite.slamCooldownTicks - 1),
    chargeCooldownTicks: Math.max(0, elite.chargeCooldownTicks - 1),
    touchCooldowns: decayCooldowns(elite.touchCooldowns),
  };
  let current = actor;
  let chargeThisTick = false;

  const setCurrent = (next: CombatActor): void => {
    current = next;
    actors.set(next.id, next);
  };
  const face = (tx: number, tz: number): void => {
    const dir = normalize(tx - current.x, tz - current.z);
    if (dir) setCurrent({ ...current, facingX: dir.x, facingZ: dir.z });
  };

  switch (state.phase) {
    case "approach": {
      const target = nearestStandingPlayer(actors, current.x, current.z);
      if (!target) {
        state = { ...state, targetId: null };
        break;
      }
      state = { ...state, targetId: target.id };
      face(target.actor.x, target.actor.z);
      const dx = target.actor.x - current.x;
      const dz = target.actor.z - current.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= BIG_BULLY_CONFIG.slamRange + 1e-9 && state.slamCooldownTicks === 0) {
        const anchorX = current.x;
        const anchorZ = current.z;
        state = {
          ...state,
          phase: "slam_windup",
          windupTicksRemaining: BIG_BULLY_CONFIG.slamWindupTicks,
          slamCooldownTicks: BIG_BULLY_CONFIG.slamCooldownTicks,
          anchorX,
          anchorZ,
        };
        events.push({
          type: "slam_telegraph",
          enemyId: current.id,
          x: anchorX,
          z: anchorZ,
          radius: BIG_BULLY_CONFIG.slamRange,
          endTick: tick + BIG_BULLY_CONFIG.slamWindupTicks,
        });
      } else if (
        dist >= BIG_BULLY_CONFIG.chargeMinRange - 1e-9 &&
        dist <= BIG_BULLY_CONFIG.chargeMaxRange + 1e-9 &&
        state.chargeCooldownTicks === 0
      ) {
        const dir = normalize(dx, dz) ??
          normalize(current.facingX, current.facingZ) ?? { x: 1, z: 0 };
        const staticHit = raycastStatic(
          current.x,
          current.z,
          dir.x,
          dir.z,
          BIG_BULLY_CONFIG.chargeMaxDistance,
          geometry,
        );
        const stopDistance = Math.min(BIG_BULLY_CONFIG.chargeMaxDistance, staticHit.distance);
        state = {
          ...state,
          phase: "charge_windup",
          windupTicksRemaining: BIG_BULLY_CONFIG.chargeWindupTicks,
          chargeCooldownTicks: BIG_BULLY_CONFIG.chargeCooldownTicks,
          chargeDirX: dir.x,
          chargeDirZ: dir.z,
          chargeRemainingDistance: stopDistance,
          anchorX: current.x,
          anchorZ: current.z,
        };
        setCurrent({ ...current, facingX: dir.x, facingZ: dir.z });
        events.push({
          type: "charge_telegraph",
          enemyId: current.id,
          fromX: current.x,
          fromZ: current.z,
          toX: current.x + dir.x * stopDistance,
          toZ: current.z + dir.z * stopDistance,
          width: BIG_BULLY_CONFIG.chargeWidth,
        });
      } else {
        const dir = normalize(dx, dz);
        if (dir) {
          const step = BIG_BULLY_CONFIG.speed * DT;
          const nx = current.x + dir.x * step;
          const nz = current.z + dir.z * step;
          setCurrent({ ...current, x: nx, z: nz });
        }
      }
      break;
    }
    case "slam_windup": {
      const remaining = state.windupTicksRemaining - 1;
      if (remaining > 0) {
        state = { ...state, windupTicksRemaining: remaining };
        break;
      }
      const anchorX = state.anchorX;
      const anchorZ = state.anchorZ;
      const playerIds: number[] = [];
      for (const player of standingPlayers()) {
        if (hypot(player.x, player.z, anchorX, anchorZ) > BIG_BULLY_CONFIG.slamRange + 1e-9) {
          continue;
        }
        const away = normalize(player.x - anchorX, player.z - anchorZ) ?? { x: 1, z: 0 };
        const hit = applyPlayerHit(
          player,
          BIG_BULLY_CONFIG.slamDamage,
          doorstopTier,
          away,
          BIG_BULLY_CONFIG.slamKnockback,
        );
        actors.set(player.id, hit.target);
        if (hit.applied > 0) {
          playerIds.push(player.id);
          events.push({
            type: "melee_hit",
            enemyId: current.id,
            targetId: player.id,
            damage: hit.applied,
            x: player.x,
            z: player.z,
            ...(hit.doorstopBlocked > 0 ? { doorstopBlocked: hit.doorstopBlocked } : {}),
          });
        }
      }
      events.push({
        type: "slam_impact",
        enemyId: current.id,
        x: anchorX,
        z: anchorZ,
        radius: BIG_BULLY_CONFIG.slamRange,
        playerIds,
        hearthHit: false,
      });
      state = {
        ...state,
        phase: "slam_recover",
        windupTicksRemaining: 0,
        recoverTicksRemaining: BIG_BULLY_CONFIG.slamRecoverTicks,
      };
      break;
    }
    case "slam_recover":
    case "charge_recover": {
      const remaining = state.recoverTicksRemaining - 1;
      if (remaining > 0) {
        state = { ...state, recoverTicksRemaining: remaining };
      } else {
        state = { ...state, phase: "approach", recoverTicksRemaining: 0 };
      }
      break;
    }
    case "charge_windup": {
      const remaining = state.windupTicksRemaining - 1;
      if (remaining > 0) {
        state = { ...state, windupTicksRemaining: remaining };
      } else {
        state = { ...state, phase: "charging", windupTicksRemaining: 0 };
        chargeThisTick = true;
      }
      break;
    }
    case "charging": {
      chargeThisTick = true;
      break;
    }
    case "stunned": {
      const remaining = state.stunTicksRemaining - 1;
      if (remaining > 0) {
        state = { ...state, stunTicksRemaining: remaining };
      } else {
        setCurrent({ ...current, damageTakenMult: 1 });
        state = {
          ...state,
          phase: "charge_recover",
          stunTicksRemaining: 0,
          recoverTicksRemaining: BIG_BULLY_CONFIG.chargeRecoverTicks,
        };
      }
      break;
    }
  }

  if (chargeThisTick) {
    const stepLength = Math.min(BIG_BULLY_CONFIG.chargeSpeed * DT, state.chargeRemainingDistance);
    const dirX = state.chargeDirX;
    const dirZ = state.chargeDirZ;
    const staticHit = raycastStatic(current.x, current.z, dirX, dirZ, stepLength, geometry);
    if (staticHit.kind !== null) {
      const nx = current.x + dirX * staticHit.distance;
      const nz = current.z + dirZ * staticHit.distance;
      setCurrent({
        ...current,
        x: nx,
        z: nz,
        damageTakenMult: BIG_BULLY_CONFIG.chargeStunnedDamageMult,
      });
      events.push({
        type: "charge_impact",
        enemyId: current.id,
        x: nx,
        z: nz,
        hitPlayerId: null,
        stunned: true,
      });
      events.push({
        type: "charge_stun",
        enemyId: current.id,
        x: nx,
        z: nz,
        durationTicks: BIG_BULLY_CONFIG.chargeStunTicks,
      });
      state = {
        ...state,
        phase: "stunned",
        stunTicksRemaining: BIG_BULLY_CONFIG.chargeStunTicks,
        chargeRemainingDistance: 0,
        recoverTicksRemaining: 0,
      };
    } else {
      const playerHit = firstPlayerOnChargeSegment(
        current.x,
        current.z,
        dirX,
        dirZ,
        stepLength,
        standingPlayers(),
      );
      if (playerHit !== null) {
        const nx = current.x + dirX * playerHit.t;
        const nz = current.z + dirZ * playerHit.t;
        setCurrent({ ...current, x: nx, z: nz });
        const hit = applyPlayerHit(
          playerHit.player,
          BIG_BULLY_CONFIG.chargeDamage,
          doorstopTier,
          { x: dirX, z: dirZ },
          BIG_BULLY_CONFIG.chargeKnockback,
        );
        actors.set(playerHit.player.id, hit.target);
        if (hit.applied > 0) {
          events.push({
            type: "melee_hit",
            enemyId: current.id,
            targetId: playerHit.player.id,
            damage: hit.applied,
            x: playerHit.player.x,
            z: playerHit.player.z,
            ...(hit.doorstopBlocked > 0 ? { doorstopBlocked: hit.doorstopBlocked } : {}),
          });
        }
        events.push({
          type: "charge_impact",
          enemyId: current.id,
          x: nx,
          z: nz,
          hitPlayerId: playerHit.player.id,
          stunned: false,
        });
        state = {
          ...state,
          phase: "charge_recover",
          chargeRemainingDistance: 0,
          recoverTicksRemaining: BIG_BULLY_CONFIG.chargeRecoverTicks,
        };
      } else {
        const nx = current.x + dirX * stepLength;
        const nz = current.z + dirZ * stepLength;
        setCurrent({ ...current, x: nx, z: nz });
        const remaining = state.chargeRemainingDistance - stepLength;
        if (remaining <= 1e-9) {
          events.push({
            type: "charge_impact",
            enemyId: current.id,
            x: nx,
            z: nz,
            hitPlayerId: null,
            stunned: false,
          });
          state = {
            ...state,
            phase: "charge_recover",
            chargeRemainingDistance: 0,
            recoverTicksRemaining: BIG_BULLY_CONFIG.chargeRecoverTicks,
          };
        } else {
          state = { ...state, chargeRemainingDistance: remaining };
        }
      }
    }
  }

  // Touch contact outside attacks (approach/recover/stunned).
  if (
    state.phase === "approach" ||
    state.phase === "slam_recover" ||
    state.phase === "charge_recover" ||
    state.phase === "stunned"
  ) {
    const cooldowns: Record<number, number> = { ...state.touchCooldowns };
    for (const player of standingPlayers()) {
      if ((cooldowns[player.id] ?? 0) > 0) continue;
      if (hypot(player.x, player.z, current.x, current.z) > current.radius + player.radius + 1e-9) {
        continue;
      }
      cooldowns[player.id] = BIG_BULLY_CONFIG.touchCooldownTicks;
      const hit = applyPlayerHit(player, BIG_BULLY_CONFIG.touchDamage, doorstopTier, null, 0);
      actors.set(player.id, hit.target);
      if (hit.applied > 0) {
        events.push({
          type: "melee_hit",
          enemyId: current.id,
          targetId: player.id,
          damage: hit.applied,
          x: player.x,
          z: player.z,
          ...(hit.doorstopBlocked > 0 ? { doorstopBlocked: hit.doorstopBlocked } : {}),
        });
      }
    }
    state = { ...state, touchCooldowns: cooldowns };
  }

  return state;
}

function moveRollerWithBounce(
  actor: CombatActor,
  vx: number,
  vz: number,
  speedMult: number,
  geometry: StaticGeometry,
): { x: number; z: number; vx: number; vz: number } {
  let x = actor.x + vx * DT * speedMult;
  let z = actor.z + vz * DT * speedMult;
  let rvx = vx;
  let rvz = vz;
  const { halfW, halfD } = geometry.bounds;
  const maxX = halfW - actor.radius;
  const maxZ = halfD - actor.radius;
  if (x > maxX) {
    x = maxX;
    if (rvx > 0) rvx = -rvx;
  } else if (x < -maxX) {
    x = -maxX;
    if (rvx < 0) rvx = -rvx;
  }
  if (z > maxZ) {
    z = maxZ;
    if (rvz > 0) rvz = -rvz;
  } else if (z < -maxZ) {
    z = -maxZ;
    if (rvz < 0) rvz = -rvz;
  }
  for (let pass = 0; pass < 2; pass += 1) {
    for (const circle of geometry.circles) {
      const dx = x - circle.x;
      const dz = z - circle.z;
      const minDist = circle.r + actor.radius;
      const dist = Math.hypot(dx, dz);
      if (dist >= minDist) continue;
      let nx: number;
      let nz: number;
      if (dist > 1e-9) {
        nx = dx / dist;
        nz = dz / dist;
      } else {
        const vlen = Math.hypot(rvx, rvz) || 1;
        nx = -rvx / vlen;
        nz = -rvz / vlen;
      }
      x = circle.x + nx * minDist;
      z = circle.z + nz * minDist;
      const vn = rvx * nx + rvz * nz;
      if (vn < 0) {
        rvx -= 2 * vn * nx;
        rvz -= 2 * vn * nz;
      }
    }
    if (x > maxX) {
      x = maxX;
      if (rvx > 0) rvx = -rvx;
    } else if (x < -maxX) {
      x = -maxX;
      if (rvx < 0) rvx = -rvx;
    }
    if (z > maxZ) {
      z = maxZ;
      if (rvz > 0) rvz = -rvz;
    } else if (z < -maxZ) {
      z = -maxZ;
      if (rvz < 0) rvz = -rvz;
    }
  }
  return { x, z, vx: rvx, vz: rvz };
}

/** Apply the Big Roller dash-shove effect: slow ×0.5 for 30 ticks and deflect 15° away. */
export function applyRollerShove(
  elite: RollerEliteState,
  dashDirX: number,
  dashDirZ: number,
): RollerEliteState {
  const speed = Math.hypot(elite.vx, elite.vz) || BIG_ROLLER_CONFIG.speed;
  const velAngle = Math.atan2(elite.vz, elite.vx);
  const dashAngle = Math.atan2(dashDirZ, dashDirX);
  let delta = velAngle - dashAngle;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  const deflect = (BIG_ROLLER_CONFIG.shoveDeflectDeg * Math.PI) / 180;
  const sign = delta >= -1e-9 ? 1 : -1;
  const angle = velAngle + sign * deflect;
  return {
    ...elite,
    vx: Math.cos(angle) * speed,
    vz: Math.sin(angle) * speed,
    slowTicksRemaining: BIG_ROLLER_CONFIG.shoveSlowTicks,
  };
}

function stepRoller(
  actors: Map<number, CombatActor>,
  elite: RollerEliteState,
  geometry: StaticGeometry,
  activeProjectileCount: number,
  nextProjectileId: number,
  doorstopTier: number,
  events: GameEvent[],
  projectileSpawns: EnemyProjectile[],
): { elite: RollerEliteState; nextProjectileId: number } {
  const actor = actors.get(elite.id);
  if (actor?.status !== "up" || !actor.solid) {
    return { elite, nextProjectileId };
  }
  let state = elite;
  let current = actor;
  let nextId = nextProjectileId;

  let ringTimer = state.ringTimerTicks;
  let stopRemaining = state.stopTicksRemaining;
  let slowRemaining = state.slowTicksRemaining;
  let vx = state.vx;
  let vz = state.vz;
  const slowMult = slowRemaining > 0 ? BIG_ROLLER_CONFIG.shoveSlowMult : 1;

  if (stopRemaining > 0) {
    stopRemaining -= 1;
    ringTimer = Math.max(0, ringTimer - 1);
  } else {
    ringTimer -= 1;
    if (ringTimer <= 0) {
      ringTimer = BIG_ROLLER_CONFIG.ringIntervalTicks;
      stopRemaining = BIG_ROLLER_CONFIG.ringStopTicks - 1;
      // Fire the 8-orb ring at the seeded base angle, respecting the 64-orb cap.
      let activeCount = activeProjectileCount + projectileSpawns.length;
      let spawned = 0;
      for (let i = 0; i < BIG_ROLLER_CONFIG.ringOrbCount; i += 1) {
        if (activeCount >= 64) break;
        const angle =
          state.ringBaseAngle + i * ((BIG_ROLLER_CONFIG.ringAngleStepDeg * Math.PI) / 180);
        const ovx = Math.cos(angle) * BIG_ROLLER_CONFIG.ringOrbSpeed;
        const ovz = Math.sin(angle) * BIG_ROLLER_CONFIG.ringOrbSpeed;
        const id = nextId;
        nextId += 1;
        activeCount += 1;
        spawned += 1;
        projectileSpawns.push({
          id,
          ownerId: current.id,
          kind: "roller",
          x: current.x,
          z: current.z,
          vx: ovx,
          vz: ovz,
          radius: BIG_ROLLER_CONFIG.ringOrbRadius,
          damage: BIG_ROLLER_CONFIG.ringOrbDamage,
          ttlTicks: BIG_ROLLER_CONFIG.ringOrbTtlTicks,
        });
        events.push({
          type: "orb_spawn",
          projectileId: id,
          ownerId: current.id,
          kind: "roller",
          x: current.x,
          z: current.z,
          vx: ovx,
          vz: ovz,
          ttlTicks: BIG_ROLLER_CONFIG.ringOrbTtlTicks,
        });
      }
      events.push({
        type: "roller_ring",
        enemyId: current.id,
        x: current.x,
        z: current.z,
        orbCount: spawned,
      });
    } else {
      if (Math.hypot(vx, vz) <= 1e-9) {
        vx = state.seededDirX * BIG_ROLLER_CONFIG.speed;
        vz = state.seededDirZ * BIG_ROLLER_CONFIG.speed;
      }
      const moved = moveRollerWithBounce(current, vx, vz, slowMult, geometry);
      current = { ...current, x: moved.x, z: moved.z };
      vx = moved.vx;
      vz = moved.vz;
      actors.set(current.id, current);
    }
  }
  if (slowRemaining > 0) slowRemaining -= 1;
  state = {
    ...state,
    vx,
    vz,
    slowTicksRemaining: slowRemaining,
    ringTimerTicks: ringTimer,
    stopTicksRemaining: stopRemaining,
    touchCooldowns: decayCooldowns(state.touchCooldowns),
  };

  // Contact: 14 dmg + 8 u/s knockback, per-player 0.8 s cooldown; does not stop rolling.
  const cooldowns: Record<number, number> = { ...state.touchCooldowns };
  const players = [...actors.values()]
    .filter((candidate) => candidate.faction === "player" && candidate.status === "up")
    .sort((a, b) => a.id - b.id);
  for (const player of players) {
    if ((cooldowns[player.id] ?? 0) > 0) continue;
    if (hypot(player.x, player.z, current.x, current.z) > current.radius + player.radius + 1e-9) {
      continue;
    }
    cooldowns[player.id] = BIG_ROLLER_CONFIG.contactCooldownTicks;
    const away = normalize(player.x - current.x, player.z - current.z) ?? { x: 1, z: 0 };
    const hit = applyPlayerHit(
      player,
      BIG_ROLLER_CONFIG.contactDamage,
      doorstopTier,
      away,
      BIG_ROLLER_CONFIG.contactKnockback,
    );
    actors.set(player.id, hit.target);
    if (hit.applied > 0) {
      events.push({
        type: "melee_hit",
        enemyId: current.id,
        targetId: player.id,
        damage: hit.applied,
        x: player.x,
        z: player.z,
        ...(hit.doorstopBlocked > 0 ? { doorstopBlocked: hit.doorstopBlocked } : {}),
      });
    }
  }
  state = { ...state, touchCooldowns: cooldowns };
  return { elite: state, nextProjectileId: nextId };
}

/**
 * Pure deterministic elite AI tick for The Big Bully and The Big Roller (C6 §3).
 * Applies slam/charge/touch/ring/contact damage and knockback, spawns roller ring orbs,
 * and reflects the roller off static geometry.
 */
export function stepEliteAi(context: EliteAiContext): EliteAiResult {
  const actors = new Map<number, CombatActor>();
  for (const actor of [...context.actors].sort((a, b) => a.id - b.id)) {
    actors.set(actor.id, actor);
  }
  const events: GameEvent[] = [];
  const projectileSpawns: EnemyProjectile[] = [];
  let nextProjectileId = context.nextProjectileId;
  const sortedActors = (): CombatActor[] => [...actors.values()].sort((a, b) => a.id - b.id);
  const doorstopTier = context.doorstopTier ?? 0;
  let elite: EliteRuntimeState = context.elite;

  if (elite.kind === "bully") {
    elite = stepBully(actors, elite, context.geometry, context.tick, doorstopTier, events);
  } else {
    const result = stepRoller(
      actors,
      elite,
      context.geometry,
      context.activeProjectileCount,
      nextProjectileId,
      doorstopTier,
      events,
      projectileSpawns,
    );
    elite = result.elite;
    nextProjectileId = result.nextProjectileId;
  }

  return {
    actors: sortedActors(),
    elite,
    events,
    projectileSpawns,
    nextProjectileId,
  };
}

export { BIG_BULLY_CONFIG, BIG_ROLLER_CONFIG };
