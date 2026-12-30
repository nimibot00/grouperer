import type { StaticGeometry } from "@grouperer/sim";
import { DT } from "@grouperer/sim";
import type { CombatActor } from "../actors.js";
import { MAX_ENEMY_PROJECTILES } from "../balance.js";
import { applyDamage } from "../combat/damage.js";
import type { EnemyProjectile } from "../combat/projectiles.js";
import type { BossAbilityKind, BossPhase } from "../content/boss.js";
import { bossPhaseFor, THE_LONG_NIGHT_CONFIG } from "../content/boss.js";
import { fastBalance } from "../content/fastBalance.js";
import type { GameEvent } from "../events.js";
import type { EnemyCounts } from "../generators/encounter.js";
import { clampKnockback } from "../physics/collision.js";
import { rngForStream } from "../rng.js";

export type BossFsmPhase =
  "approach" | "stomp_windup" | "volley_windup" | "shockwave_windup" | "shockwave_active";

export interface BossRuntimeState {
  readonly kind: "long_night";
  readonly id: number;
  readonly fsmPhase: BossFsmPhase;
  readonly hpPhase: BossPhase;
  readonly ability: BossAbilityKind | null;
  readonly windupTicksRemaining: number;
  readonly cooldownTicks: number;
  readonly targetId: number | null;
  readonly anchorX: number;
  readonly anchorZ: number;
  readonly castIndex: number;
  readonly lastAbility: BossAbilityKind | null;
  readonly sameAbilityCount: number;
  /** Active Shockwave frames processed (0 based while the ring is expanding). */
  readonly shockwaveFrame: number;
  readonly shockwaveRadius: number;
  readonly shockwaveHitPlayerIds: readonly number[];
  readonly touchCooldowns: Readonly<Record<number, number>>;
  readonly addWavesTriggered: readonly boolean[];
  readonly deathEmitted: boolean;
}

export function createBossRuntime(id: number): BossRuntimeState {
  const fast = fastBalance();
  return {
    kind: "long_night",
    id,
    fsmPhase: "approach",
    hpPhase: 1,
    ability: null,
    windupTicksRemaining: 0,
    cooldownTicks:
      fast === null
        ? 0
        : Math.round(
            THE_LONG_NIGHT_CONFIG.abilityCooldownTicksByPhase[1] * fast.eliteBossTimerMult,
          ),
    targetId: null,
    anchorX: 0,
    anchorZ: 0,
    castIndex: 0,
    lastAbility: null,
    sameAbilityCount: 0,
    shockwaveFrame: 0,
    shockwaveRadius: 0,
    shockwaveHitPlayerIds: [],
    touchCooldowns: {},
    addWavesTriggered: THE_LONG_NIGHT_CONFIG.addWaves.map(() => false),
    deathEmitted: false,
  };
}

export interface BossSummon {
  readonly waveIndex: number;
  readonly enemies: EnemyCounts;
  readonly count: number;
}

export interface BossAiContext {
  readonly actors: readonly CombatActor[];
  readonly boss: BossRuntimeState;
  readonly geometry: StaticGeometry;
  readonly tick: number;
  readonly runSeed: string;
  readonly nodeId: string;
  readonly activeProjectileCount: number;
  readonly nextProjectileId: number;
  readonly doorstopTier?: number;
}

export interface BossAiResult {
  readonly actors: CombatActor[];
  readonly boss: BossRuntimeState;
  readonly events: GameEvent[];
  readonly projectileSpawns: EnemyProjectile[];
  readonly nextProjectileId: number;
  readonly summons: readonly BossSummon[];
}

interface TargetInfo {
  readonly id: number;
  readonly actor: CombatActor;
}

const ABILITY_ORDER: readonly BossAbilityKind[] = ["stomp", "volley", "shockwave"];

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
    const dist = Math.hypot(actor.x - x, actor.z - z);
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

/**
 * Deterministic ability roll on the fixed `boss` stream. Cast `castIndex` consumes the
 * `(castIndex + 1)`-th `nextFloat()` from `rngForStream(runSeed, "boss", nodeId)`,
 * equivalent to a persistent stream across casts while keeping ticks pure.
 */
function abilityRoll(runSeed: string, nodeId: string, castIndex: number): number {
  const rng = rngForStream(runSeed, "boss", nodeId);
  let roll = 0;
  const draws = Math.max(1, castIndex + 1);
  for (let i = 0; i < draws; i += 1) {
    roll = rng.nextFloat();
  }
  return roll;
}

function selectBossAbility(
  lastAbility: BossAbilityKind | null,
  sameAbilityCount: number,
  phase: BossPhase,
  castIndex: number,
  runSeed: string,
  nodeId: string,
): BossAbilityKind {
  const config = THE_LONG_NIGHT_CONFIG;
  const legal = ABILITY_ORDER.filter((kind) => config.abilities[kind].legalPhases.includes(phase));
  let candidates = legal;
  if (lastAbility !== null && sameAbilityCount >= config.maxSameAbilityInRow && legal.length > 1) {
    const withoutRepeat = legal.filter((kind) => kind !== lastAbility);
    if (withoutRepeat.length > 0) candidates = withoutRepeat;
  }
  if (candidates.length === 0) return "stomp";
  const roll = abilityRoll(runSeed, nodeId, castIndex);
  const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(roll * candidates.length)));
  return candidates[index] ?? "stomp";
}

/**
 * Pure deterministic boss AI tick for The Long Night (C6 §4): phase thresholds/add waves,
 * Stomp/Volley/Shockwave casts on the seeded `boss` stream, contact damage, and victory
 * death event. Adds dissolve when the room script clears.
 */
export function stepBossAi(context: BossAiContext): BossAiResult {
  const config = THE_LONG_NIGHT_CONFIG;
  const map = new Map<number, CombatActor>();
  for (const actor of [...context.actors].sort((a, b) => a.id - b.id)) {
    map.set(actor.id, actor);
  }
  const events: GameEvent[] = [];
  const projectileSpawns: EnemyProjectile[] = [];
  const summons: BossSummon[] = [];
  let nextProjectileId = context.nextProjectileId;
  let boss = context.boss;
  const sortedActors = (): CombatActor[] => [...map.values()].sort((a, b) => a.id - b.id);
  const actor = map.get(boss.id);

  if (actor?.status !== "up" || !actor.solid) {
    if (actor?.status === "dead" && !boss.deathEmitted) {
      events.push({
        type: "boss_death",
        enemyId: actor.id,
        x: actor.x,
        z: actor.z,
      });
      boss = { ...boss, deathEmitted: true };
    }
    return {
      actors: sortedActors(),
      boss,
      events,
      projectileSpawns,
      nextProjectileId,
      summons,
    };
  }

  const doorstopTier = context.doorstopTier ?? 0;
  const standingPlayers = (): CombatActor[] =>
    sortedActors().filter(
      (candidate) => candidate.faction === "player" && candidate.status === "up" && candidate.solid,
    );
  let current = actor;
  const setCurrent = (next: CombatActor): void => {
    current = next;
    map.set(next.id, next);
  };
  const face = (targetX: number, targetZ: number): void => {
    const dir = normalize(targetX - current.x, targetZ - current.z);
    if (dir) setCurrent({ ...current, facingX: dir.x, facingZ: dir.z });
  };

  // Phase changes.
  const nextHpPhase = bossPhaseFor(current.hp, current.maxHp);
  if (nextHpPhase !== boss.hpPhase) {
    boss = { ...boss, hpPhase: nextHpPhase };
    events.push({
      type: "boss_phase",
      enemyId: current.id,
      phase: nextHpPhase,
      x: current.x,
      z: current.z,
    });
  }

  // Add waves trigger once each when HP ratio reaches their threshold.
  let triggered = boss.addWavesTriggered;
  const ratio = current.maxHp > 0 ? current.hp / current.maxHp : 0;
  for (let i = 0; i < config.addWaves.length; i += 1) {
    const wave = config.addWaves[i];
    if (!wave || triggered[i]) continue;
    if (ratio > wave.hpFraction + 1e-9) continue;
    const nextTriggered = [...triggered];
    nextTriggered[i] = true;
    triggered = nextTriggered;
    const counts = { gloomling: 0, skitter: 0, spitter: 0, bulwark: 0 };
    let total = 0;
    for (const add of wave.adds) {
      counts[add.kind] += add.count;
      total += add.count;
    }
    summons.push({ waveIndex: i, enemies: counts, count: total });
  }
  if (triggered !== boss.addWavesTriggered) {
    boss = { ...boss, addWavesTriggered: triggered };
  }

  let fsm = boss.fsmPhase;
  let windup = boss.windupTicksRemaining;
  let cooldown = boss.cooldownTicks;
  let ability = boss.ability;
  let targetId = boss.targetId;
  let anchorX = boss.anchorX;
  let anchorZ = boss.anchorZ;
  let castIndex = boss.castIndex;
  let lastAbility = boss.lastAbility;
  let sameAbilityCount = boss.sameAbilityCount;
  let shockwaveFrame = boss.shockwaveFrame;
  let shockwaveRadius = boss.shockwaveRadius;
  let shockwaveHit = [...boss.shockwaveHitPlayerIds];
  const touchCooldowns = decayCooldowns(boss.touchCooldowns);

  const finishCast = (): void => {
    fsm = "approach";
    windup = 0;
    ability = null;
    targetId = null;
    shockwaveFrame = 0;
    shockwaveRadius = 0;
    shockwaveHit = [];
    cooldown = config.abilityCooldownTicksByPhase[boss.hpPhase];
  };

  const processShockwaveFrame = (): void => {
    const radius = Math.min(
      config.shockwaveEndRadius,
      config.shockwaveStartRadius + config.shockwaveSpeed * DT * (shockwaveFrame + 1),
    );
    shockwaveRadius = radius;
    const playerIds: number[] = [];
    for (const player of standingPlayers()) {
      if (shockwaveHit.includes(player.id)) continue;
      const dist = Math.hypot(player.x - current.x, player.z - current.z);
      if (Math.abs(dist - radius) > config.shockwaveHitBand + 1e-9) continue;
      shockwaveHit.push(player.id);
      playerIds.push(player.id);
      const away = normalize(player.x - current.x, player.z - current.z) ?? { x: 1, z: 0 };
      const hit = applyPlayerHit(
        player,
        config.abilities.shockwave.damage,
        doorstopTier,
        away,
        config.abilities.shockwave.knockback,
      );
      map.set(player.id, hit.target);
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
    events.push({
      type: "boss_shockwave_tick",
      enemyId: current.id,
      x: current.x,
      z: current.z,
      radius,
      playerIds,
    });
    shockwaveFrame += 1;
    if (shockwaveFrame >= config.shockwaveDurationTicks) finishCast();
  };

  switch (fsm) {
    case "approach": {
      cooldown = Math.max(0, cooldown - 1);
      const target = nearestStandingPlayer(map, current.x, current.z);
      targetId = target?.id ?? null;
      if (target && cooldown === 0) {
        const chosen = selectBossAbility(
          lastAbility,
          sameAbilityCount,
          boss.hpPhase,
          castIndex,
          context.runSeed,
          context.nodeId,
        );
        sameAbilityCount = lastAbility === chosen ? sameAbilityCount + 1 : 1;
        lastAbility = chosen;
        castIndex += 1;
        ability = chosen;
        const cfg = config.abilities[chosen];
        windup = cfg.windupTicks;
        targetId = target.id;
        if (chosen === "shockwave") {
          anchorX = current.x;
          anchorZ = current.z;
          face(target.actor.x, target.actor.z);
        } else {
          anchorX = target.actor.x;
          anchorZ = target.actor.z;
          face(anchorX, anchorZ);
        }
        fsm = `${chosen}_windup` as BossFsmPhase;
        const endTick = context.tick + cfg.windupTicks;
        if (chosen === "stomp") {
          events.push({
            type: "boss_stomp_telegraph",
            enemyId: current.id,
            x: anchorX,
            z: anchorZ,
            radius: config.stompRadius,
            endTick,
          });
        } else if (chosen === "shockwave") {
          events.push({
            type: "boss_shockwave_telegraph",
            enemyId: current.id,
            x: anchorX,
            z: anchorZ,
            startRadius: config.shockwaveStartRadius,
            endRadius: config.shockwaveEndRadius,
            endTick,
          });
        }
      } else if (target) {
        face(target.actor.x, target.actor.z);
        const dir = normalize(target.actor.x - current.x, target.actor.z - current.z);
        if (dir) {
          const step = config.speed * DT;
          setCurrent({
            ...current,
            x: current.x + dir.x * step,
            z: current.z + dir.z * step,
          });
        }
      }
      break;
    }
    case "stomp_windup": {
      const remaining = windup - 1;
      if (remaining > 0) {
        windup = remaining;
      } else {
        windup = 0;
        const playerIds: number[] = [];
        for (const player of standingPlayers()) {
          if (Math.hypot(player.x - anchorX, player.z - anchorZ) > config.stompRadius + 1e-9) {
            continue;
          }
          const away = normalize(player.x - anchorX, player.z - anchorZ) ?? { x: 1, z: 0 };
          const hit = applyPlayerHit(
            player,
            config.abilities.stomp.damage,
            doorstopTier,
            away,
            config.abilities.stomp.knockback,
          );
          map.set(player.id, hit.target);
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
          type: "boss_stomp_impact",
          enemyId: current.id,
          x: anchorX,
          z: anchorZ,
          radius: config.stompRadius,
          playerIds,
        });
        finishCast();
      }
      break;
    }
    case "volley_windup": {
      const remaining = windup - 1;
      if (remaining > 0) {
        windup = remaining;
      } else {
        windup = 0;
        const targetActor = targetId !== null ? map.get(targetId) : undefined;
        const useLive =
          targetActor?.faction === "player" && targetActor.status === "up" && targetActor.solid;
        const targetX = useLive ? targetActor.x : anchorX;
        const targetZ = useLive ? targetActor.z : anchorZ;
        const centerAngle = Math.atan2(targetZ - current.z, targetX - current.x);
        const orbCount = config.volleyOrbCountByPhase[boss.hpPhase];
        const spreadRad = (config.volleySpreadDeg * Math.PI) / 180;
        let activeCount = context.activeProjectileCount + projectileSpawns.length;
        let spawned = 0;
        for (let i = 0; i < orbCount; i += 1) {
          if (activeCount >= MAX_ENEMY_PROJECTILES) break;
          const offset = orbCount <= 1 ? 0 : -spreadRad / 2 + (spreadRad * i) / (orbCount - 1);
          const angle = centerAngle + offset;
          const vx = Math.cos(angle) * config.volleyOrbSpeed;
          const vz = Math.sin(angle) * config.volleyOrbSpeed;
          const id = nextProjectileId;
          nextProjectileId += 1;
          activeCount += 1;
          spawned += 1;
          projectileSpawns.push({
            id,
            ownerId: current.id,
            kind: "boss",
            x: current.x,
            z: current.z,
            vx,
            vz,
            radius: config.volleyOrbRadius,
            damage: config.abilities.volley.damage,
            ttlTicks: config.volleyOrbTtlTicks,
          });
          events.push({
            type: "orb_spawn",
            projectileId: id,
            ownerId: current.id,
            kind: "boss",
            x: current.x,
            z: current.z,
            vx,
            vz,
            ttlTicks: config.volleyOrbTtlTicks,
          });
        }
        events.push({
          type: "boss_volley",
          enemyId: current.id,
          x: current.x,
          z: current.z,
          orbCount: spawned,
          targetX,
          targetZ,
        });
        finishCast();
      }
      break;
    }
    case "shockwave_windup": {
      const remaining = windup - 1;
      if (remaining > 0) {
        windup = remaining;
      } else {
        windup = 0;
        fsm = "shockwave_active";
        shockwaveFrame = 0;
        shockwaveHit = [];
        processShockwaveFrame();
      }
      break;
    }
    case "shockwave_active": {
      processShockwaveFrame();
      break;
    }
  }

  // Contact with a standing player (always active, per-player 18-tick cooldown).
  for (const player of standingPlayers()) {
    if ((touchCooldowns[player.id] ?? 0) > 0) continue;
    const dist = Math.hypot(player.x - current.x, player.z - current.z);
    if (dist > current.radius + player.radius + 1e-9) continue;
    touchCooldowns[player.id] = config.contactCooldownTicks;
    const away = normalize(player.x - current.x, player.z - current.z) ?? { x: 1, z: 0 };
    const hit = applyPlayerHit(
      player,
      config.contactDamage,
      doorstopTier,
      away,
      config.contactKnockback,
    );
    map.set(player.id, hit.target);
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

  boss = {
    ...boss,
    fsmPhase: fsm,
    ability,
    windupTicksRemaining: windup,
    cooldownTicks: cooldown,
    targetId,
    anchorX,
    anchorZ,
    castIndex,
    lastAbility,
    sameAbilityCount,
    shockwaveFrame,
    shockwaveRadius,
    shockwaveHitPlayerIds: shockwaveHit,
    touchCooldowns,
  };

  return {
    actors: sortedActors(),
    boss,
    events,
    projectileSpawns,
    nextProjectileId,
    summons,
  };
}
