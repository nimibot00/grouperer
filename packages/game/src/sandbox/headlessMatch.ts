import type { PlayerStats, TeamStats } from "@grouperer/protocol";
import type { PlayerSimState, StaticGeometry } from "@grouperer/sim";
import {
  CRAWL_SPEED_MULT,
  DT,
  PLAYER_RADIUS,
  resolveStatic,
  stepPlayer,
  updateBrace,
} from "@grouperer/sim";
import type { ActorKind, ActorStatus, CombatActor } from "../actors.js";
import { createCombatActor } from "../actors.js";
import {
  BASE_PLAYER_HP,
  DOORSTOP_REDUCTION_PER_TIER,
  REVIVE_ANCHOR_RADIUS,
  REVIVE_IFRAMES_TICKS,
  REVIVE_RADIUS,
  REVIVE_RECHANNEL_LOCK_TICKS,
} from "../balance.js";
import { createBotPolicy } from "../bots/policies.js";
import type { BotObjectiveView, BotPolicy, BotPolicyKind, BotView } from "../bots/types.js";
import { botEnemyView, botPlayerView } from "../bots/types.js";
import { applyDamage } from "../combat/damage.js";
import { stepFireCooldown } from "../combat/fire.js";
import type { EnemyHistory } from "../combat/history.js";
import { createEnemyHistory, recordEnemyHistory } from "../combat/history.js";
import { resolveVolley } from "../combat/hitscan.js";
import type { OwnedBoons } from "../content/boons.js";
import { computeTeamModifiers, reviveTicksFor } from "../content/boons.js";
import type { GameEvent } from "../events.js";
import { roundHalfUp } from "../math.js";
import { decayKnockback, resolveActorCollisions } from "../physics/collision.js";
import type { ActiveDash } from "../physics/shove.js";
import { advanceLaunches, applyDashShoves, resolveLaunchedContacts } from "../physics/shove.js";
import { createPlayerStatsBook, createTeamStatsBook, creditEvents } from "../stats.js";
import { hashValue } from "../testkit/hash.js";

export interface SandboxPlayerConfig {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly policy?: BotPolicyKind;
  readonly seed?: string;
  readonly testOnlyAimbot?: boolean;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly status?: ActorStatus;
  readonly facingX?: number;
  readonly facingZ?: number;
}

export interface SandboxEnemyConfig {
  readonly id: number;
  readonly kind?: ActorKind;
  readonly x: number;
  readonly z: number;
  readonly hp?: number;
  readonly maxHp?: number;
  readonly status?: ActorStatus;
}

export interface SandboxScriptedDamage {
  readonly tick: number;
  readonly playerId: number;
  readonly amount: number;
}

export type HeadlessMatchGoal = "enemies_cleared" | "complete_revive" | "none";

export interface HeadlessMatchOptions {
  readonly runSeed?: string;
  readonly tickBudget?: number;
  readonly arena?: StaticGeometry;
  readonly players: readonly SandboxPlayerConfig[];
  readonly enemies?: readonly SandboxEnemyConfig[];
  /** Simulated input delay in ticks (0-5): bot decisions apply after this many ticks. */
  readonly inputDelayTicks?: number;
  readonly boons?: OwnedBoons;
  readonly scriptedDamage?: readonly SandboxScriptedDamage[];
  readonly goal?: HeadlessMatchGoal;
  readonly objective?: BotObjectiveView;
  /** Optional custom policy instances (by player id) for scripted tests. */
  readonly policies?: ReadonlyMap<number, BotPolicy>;
}

export interface HeadlessMatchPlayerReport {
  readonly id: number;
  readonly policy: BotPolicyKind;
  readonly x: number;
  readonly z: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: ActorStatus;
  readonly stats: PlayerStats;
}

export interface HeadlessMatchReport {
  readonly outcome: "goal" | "wipe" | "timeout";
  readonly ticks: number;
  readonly seed: string;
  readonly inputDelayTicks: number;
  readonly players: readonly HeadlessMatchPlayerReport[];
  readonly team: TeamStats;
  readonly enemiesRemaining: number;
  readonly peakEnemies: number;
  readonly peakProjectiles: number;
  readonly eventCounts: Readonly<Record<string, number>>;
  readonly invariantViolations: readonly string[];
  readonly goldenHash: string;
}

interface QueuedInput {
  readonly deliverTick: number;
  readonly decision: BotViewDecision;
}

type BotViewDecision = ReturnType<BotPolicy["decide"]>;

interface RuntimePlayer {
  readonly id: number;
  readonly kind: BotPolicyKind;
  readonly policy: BotPolicy;
  readonly queue: QueuedInput[];
  sim: PlayerSimState;
  dashId: number;
  wallBonkedDashId: number;
  fireCooldown: number;
  reviveAnchor: { targetId: number; x: number; z: number } | null;
  rechannelLock: number;
  lastStatus: ActorStatus;
}

const DEFAULT_ARENA: StaticGeometry = {
  bounds: { halfW: 10, halfD: 7 },
  circles: [],
};
const DEFAULT_SEED = "K7M2QX";
const DEFAULT_TICK_BUDGET = 400;
const CONTACT_TOLERANCE = 0.05;
const STATIC_TOLERANCE = 0.02;
const NEUTRAL: BotViewDecision = {
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  fire: false,
  dash: false,
  interact: false,
};

function unit(x: number, z: number): { x: number; z: number } | null {
  const len = Math.hypot(x, z);
  if (!Number.isFinite(len) || len <= 1e-9) return null;
  return { x: x / len, z: z / len };
}

function decisionIsValid(raw: BotViewDecision): boolean {
  for (const value of [raw.moveX, raw.moveY, raw.aimX, raw.aimY]) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < -1 || value > 1) {
      return false;
    }
  }
  return (
    typeof raw.fire === "boolean" &&
    typeof raw.dash === "boolean" &&
    typeof raw.interact === "boolean"
  );
}

function sanitizeDecision(raw: BotViewDecision): BotViewDecision {
  const axis = (value: number): number =>
    Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  return {
    moveX: axis(raw.moveX),
    moveY: axis(raw.moveY),
    aimX: axis(raw.aimX),
    aimY: axis(raw.aimY),
    fire: raw.fire === true,
    dash: raw.dash === true,
    interact: raw.interact === true,
  };
}

function setPlayerStatus(actor: CombatActor, status: ActorStatus, hp: number): CombatActor {
  return {
    ...actor,
    status,
    hp,
    solid: status !== "out" && status !== "dead",
    braceTicks: status === "up" ? actor.braceTicks : 0,
  };
}

/**
 * Headless in-process arena match used by tests and balance tooling (C8 §2).
 * Composes shared movement/dash/static collision, knockback, 3-pass actor collisions,
 * dash-shove/launch/pinball, rewind hitscan volleys, player downing and revives, with
 * seeded bots and optional simulated input delay. Returns a deterministic report and
 * invariant violations (empty for valid matches).
 */
export function runHeadlessMatch(options: HeadlessMatchOptions): HeadlessMatchReport {
  const seed = options.runSeed ?? DEFAULT_SEED;
  const tickBudget = Math.max(1, Math.floor(options.tickBudget ?? DEFAULT_TICK_BUDGET));
  const geometry = options.arena ?? DEFAULT_ARENA;
  const delay = Math.max(0, Math.min(5, Math.floor(options.inputDelayTicks ?? 0)));
  const mods = computeTeamModifiers(options.boons ?? {});
  const doorstopTier = Math.max(
    0,
    Math.min(2, Math.round((1 - mods.bracedDamageTakenMult) / DOORSTOP_REDUCTION_PER_TIER)),
  );
  const reviveTicks = reviveTicksFor(mods);
  const goal: HeadlessMatchGoal =
    options.goal ?? ((options.enemies?.length ?? 0) > 0 ? "enemies_cleared" : "none");

  const actorMap = new Map<number, CombatActor>();
  const runtimes = new Map<number, RuntimePlayer>();
  const playerIds: number[] = [];

  for (const config of options.players) {
    if (actorMap.has(config.id)) throw new Error(`duplicate actor id ${config.id}`);
    const maxHp = config.maxHp ?? BASE_PLAYER_HP;
    const status = config.status ?? "up";
    const hp = config.hp ?? (status === "up" ? maxHp : 0);
    const start = resolveStatic(config.x, config.z, PLAYER_RADIUS, geometry);
    const facingX = config.facingX ?? 0;
    const facingZ = config.facingZ ?? -1;
    const actor = createCombatActor({
      id: config.id,
      kind: "player",
      x: start.x,
      z: start.z,
      hp,
      maxHp,
      status,
      facingX,
      facingZ,
    });
    actorMap.set(config.id, actor);
    playerIds.push(config.id);
    const kind: BotPolicyKind = config.policy ?? "fighter";
    const policy =
      options.policies?.get(config.id) ??
      createBotPolicy(kind, {
        seed: config.seed ?? `${seed}:bot:${config.id}:${kind}`,
        testOnlyAimbot: config.testOnlyAimbot === true,
      });
    runtimes.set(config.id, {
      id: config.id,
      kind,
      policy,
      queue: [],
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
      dashId: 0,
      wallBonkedDashId: 0,
      fireCooldown: 0,
      reviveAnchor: null,
      rechannelLock: 0,
      lastStatus: status,
    });
  }

  for (const config of options.enemies ?? []) {
    if (actorMap.has(config.id)) throw new Error(`duplicate actor id ${config.id}`);
    const kind = config.kind ?? "gloomling";
    const stats = createCombatActor({ id: config.id, kind, x: config.x, z: config.z });
    const start = resolveStatic(config.x, config.z, stats.radius, geometry);
    const status = config.status ?? "up";
    const maxHp = config.maxHp ?? stats.maxHp;
    const hp = config.hp ?? (status === "up" ? maxHp : 0);
    actorMap.set(
      config.id,
      createCombatActor({
        id: config.id,
        kind,
        x: start.x,
        z: start.z,
        hp,
        maxHp,
        status,
      }),
    );
  }

  const playerStats = createPlayerStatsBook(playerIds);
  const teamStats = createTeamStatsBook();
  const eventCounts: Record<string, number> = {};
  const violations = new Set<string>();
  const hitKeys = new Set<string>();
  const reviveProgress = new Map<number, number>();
  let history: EnemyHistory = createEnemyHistory();
  let ticksRun = 0;
  let outcome: HeadlessMatchReport["outcome"] = "timeout";
  const initialEnemyCount = (options.enemies ?? []).length;

  const sortedActors = (): CombatActor[] => [...actorMap.values()].sort((a, b) => a.id - b.id);
  const setActors = (actors: readonly CombatActor[]): void => {
    for (const actor of actors) actorMap.set(actor.id, actor);
  };
  const syncPlayerPositions = (): void => {
    for (const runtime of runtimes.values()) {
      const actor = actorMap.get(runtime.id);
      if (!actor) continue;
      if (actor.x !== runtime.sim.x || actor.z !== runtime.sim.z) {
        runtime.sim = { ...runtime.sim, x: actor.x, z: actor.z };
      }
    }
  };
  const runtimeOfActor = (id: number): RuntimePlayer | undefined => runtimes.get(id);

  const recordDownedTransitions = (events: GameEvent[]): void => {
    for (const id of [...runtimes.keys()].sort((a, b) => a - b)) {
      const runtime = runtimes.get(id);
      const actor = actorMap.get(id);
      if (!runtime || !actor) continue;
      if (runtime.lastStatus === "up" && actor.status === "downed") {
        runtime.lastStatus = "downed";
        runtime.reviveAnchor = null;
        reviveProgress.delete(id);
        events.push({ type: "downed", playerId: id, x: actor.x, z: actor.z });
      } else if (runtime.lastStatus === "downed" && actor.status === "up") {
        runtime.lastStatus = "up";
      } else if (runtime.lastStatus !== actor.status) {
        runtime.lastStatus = actor.status;
      }
    }
  };

  const buildView = (selfId: number, tick: number): BotView => {
    const players = [];
    const enemies = [];
    for (const actor of sortedActors()) {
      if (actor.faction === "player") {
        const runtime = runtimes.get(actor.id);
        if (!runtime) continue;
        players.push(
          botPlayerView(actor, {
            dashCooldownTicks: runtime.sim.dashCooldownTicks,
            dashTicksRemaining: runtime.sim.dashTicksRemaining,
            dashIFrameTicksRemaining: runtime.sim.dashIFrameTicksRemaining,
          }),
        );
      } else {
        enemies.push(botEnemyView(actor));
      }
    }
    return {
      tick,
      selfId,
      players,
      enemies,
      geometry,
      ...(options.objective !== undefined ? { objective: options.objective } : {}),
    };
  };

  const checkInvariants = (tick: number): void => {
    const actors = sortedActors();
    const { halfW, halfD } = geometry.bounds;
    for (const actor of actors) {
      const label = `tick ${tick} actor ${actor.id}`;
      for (const [name, value] of [
        ["x", actor.x],
        ["z", actor.z],
        ["facingX", actor.facingX],
        ["facingZ", actor.facingZ],
        ["kbX", actor.kbX],
        ["kbZ", actor.kbZ],
        ["hp", actor.hp],
        ["maxHp", actor.maxHp],
      ] as const) {
        if (!Number.isFinite(value)) violations.add(`${label}: non-finite ${name}`);
      }
      if (actor.hp < 0 || actor.hp > actor.maxHp) {
        violations.add(`${label}: hp ${actor.hp} outside [0, ${actor.maxHp}]`);
      }
      const expectedSolid = actor.status !== "out" && actor.status !== "dead";
      if (actor.solid !== expectedSolid) {
        violations.add(`${label}: solid mismatch for status ${actor.status}`);
      }
      if (actor.status === "up" && actor.hp <= 0) {
        violations.add(`${label}: up with hp ${actor.hp}`);
      }
      if (
        (actor.status === "downed" || actor.status === "out" || actor.status === "dead") &&
        actor.hp !== 0
      ) {
        violations.add(`${label}: ${actor.status} with hp ${actor.hp}`);
      }
      if (!actor.solid) continue;
      if (Math.abs(actor.x) > halfW - actor.radius + STATIC_TOLERANCE) {
        violations.add(`${label}: x ${actor.x} out of bounds`);
      }
      if (Math.abs(actor.z) > halfD - actor.radius + STATIC_TOLERANCE) {
        violations.add(`${label}: z ${actor.z} out of bounds`);
      }
      for (const circle of geometry.circles) {
        const dist = Math.hypot(actor.x - circle.x, actor.z - circle.z);
        if (dist < circle.r + actor.radius - STATIC_TOLERANCE) {
          violations.add(`${label}: overlaps static circle at ${circle.x},${circle.z}`);
        }
      }
    }
    for (let i = 0; i < actors.length; i += 1) {
      const a = actors[i];
      if (!a?.solid) continue;
      for (let j = i + 1; j < actors.length; j += 1) {
        const b = actors[j];
        if (!b?.solid) continue;
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        if (dist < a.radius + b.radius - CONTACT_TOLERANCE) {
          violations.add(`tick ${tick}: actors ${a.id} and ${b.id} overlap (${dist.toFixed(3)})`);
        }
      }
    }
    for (const runtime of runtimes.values()) {
      const actor = actorMap.get(runtime.id);
      if (!actor) {
        violations.add(`tick ${tick}: missing actor for player ${runtime.id}`);
        continue;
      }
      if (Math.abs(actor.x - runtime.sim.x) > 1e-6 || Math.abs(actor.z - runtime.sim.z) > 1e-6) {
        violations.add(`tick ${tick}: player ${runtime.id} sim/actor position mismatch`);
      }
      for (const value of [
        runtime.sim.x,
        runtime.sim.z,
        runtime.sim.facingX,
        runtime.sim.facingZ,
        runtime.fireCooldown,
      ]) {
        if (!Number.isFinite(value)) {
          violations.add(`tick ${tick}: player ${runtime.id} non-finite runtime value`);
        }
      }
    }
  };

  for (let tick = 0; tick < tickBudget; tick += 1) {
    const tickEvents: GameEvent[] = [];

    // 1. Scripted test damage (used to exercise downed/revive paths deterministically).
    for (const script of options.scriptedDamage ?? []) {
      if (script.tick !== tick) continue;
      const actor = actorMap.get(script.playerId);
      if (actor?.faction !== "player" || actor.status !== "up") continue;
      const result = applyDamage(actor, {
        rawDamage: script.amount,
        source: "enemy",
        doorstopTier,
      });
      actorMap.set(actor.id, result.target);
      if (result.outcome.applied > 0) {
        const runtime = runtimes.get(actor.id);
        if (runtime) {
          runtime.rechannelLock = REVIVE_RECHANNEL_LOCK_TICKS;
          runtime.reviveAnchor = null;
        }
      }
    }
    recordDownedTransitions(tickEvents);

    // 2. Bots sample a view, queue decisions, and deliver delayed inputs.
    const inputs = new Map<number, BotViewDecision>();
    for (const runtime of [...runtimes.values()].sort((a, b) => a.id - b.id)) {
      const view = buildView(runtime.id, tick);
      const raw = runtime.policy.decide(view);
      if (!decisionIsValid(raw)) {
        violations.add(`tick ${tick}: player ${runtime.id} produced an invalid bot decision`);
      }
      runtime.queue.push({ deliverTick: tick + delay, decision: sanitizeDecision(raw) });
      const front = runtime.queue[0];
      if (front !== undefined && front.deliverTick <= tick) {
        runtime.queue.shift();
        inputs.set(runtime.id, front.decision);
      } else {
        inputs.set(runtime.id, NEUTRAL);
      }
    }

    // 3. Player movement/dash through the shared sim step.
    const startPositions = new Map<number, { x: number; z: number }>();
    for (const actor of sortedActors()) startPositions.set(actor.id, { x: actor.x, z: actor.z });
    const dashingThisTick = new Map<number, boolean>();
    const activeDashes: ActiveDash[] = [];
    for (const runtime of [...runtimes.values()].sort((a, b) => a.id - b.id)) {
      const actor = actorMap.get(runtime.id);
      if (!actor) continue;
      dashingThisTick.set(runtime.id, false);
      if (actor.status === "out") continue;
      const input = inputs.get(runtime.id) ?? NEUTRAL;
      const standing = actor.status === "up";
      const wasDashing = runtime.sim.dashTicksRemaining > 0;
      const step = stepPlayer(
        runtime.sim,
        {
          moveX: standing ? input.moveX : 0,
          moveZ: standing ? input.moveY : 0,
          aimX: input.aimX,
          aimZ: input.aimY,
          dash: standing && input.dash,
        },
        geometry,
        { moveSpeedMult: standing ? mods.moveSpeedMult : CRAWL_SPEED_MULT, carryEmber: false },
      );
      runtime.sim = step.state;
      if (step.startedDash) {
        runtime.dashId += 1;
        runtime.wallBonkedDashId = 0;
      }
      const dashing = wasDashing || step.startedDash;
      dashingThisTick.set(runtime.id, dashing);
      if (dashing && step.hitStatic && runtime.wallBonkedDashId !== runtime.dashId) {
        runtime.wallBonkedDashId = runtime.dashId;
        tickEvents.push({ type: "wall_bonk", playerId: runtime.id });
      }
      if (dashing) {
        const dir = unit(runtime.sim.dashDirX, runtime.sim.dashDirZ) ?? {
          x: runtime.sim.facingX,
          z: runtime.sim.facingZ,
        };
        activeDashes.push({
          playerId: runtime.id,
          dashId: runtime.dashId,
          dirX: dir.x,
          dirZ: dir.z,
          shoveDamageMult: mods.shoveDamageMult,
          shoveForceMult: mods.shoveForceMult,
        });
      }
      actorMap.set(runtime.id, {
        ...actor,
        x: runtime.sim.x,
        z: runtime.sim.z,
        facingX: runtime.sim.facingX,
        facingZ: runtime.sim.facingZ,
      });
    }

    // 4. Knockback movement + decay for every solid actor.
    for (const actor of sortedActors()) {
      if (!actor.solid) continue;
      if (actor.kbX === 0 && actor.kbZ === 0) continue;
      const nx = actor.x + actor.kbX * DT;
      const nz = actor.z + actor.kbZ * DT;
      const clamped = resolveStatic(nx, nz, actor.radius, geometry);
      const moved: CombatActor = { ...actor, x: clamped.x, z: clamped.z };
      const decayed = decayKnockback(moved);
      actorMap.set(actor.id, decayed);
      const runtime = runtimeOfActor(actor.id);
      if (runtime) runtime.sim = { ...runtime.sim, x: decayed.x, z: decayed.z };
    }

    // 5. Launched contacts, launch timers, and dash-shoves.
    const pinball = resolveLaunchedContacts(sortedActors());
    setActors(pinball.actors);
    tickEvents.push(...pinball.events);
    setActors(advanceLaunches(sortedActors()));
    if (activeDashes.length > 0) {
      const shove = applyDashShoves(sortedActors(), activeDashes, hitKeys);
      setActors(shove.actors);
      for (const key of shove.newHitKeys) hitKeys.add(key);
      tickEvents.push(...shove.events);
    }
    syncPlayerPositions();

    // 6. Brace update (using tick displacement) then 3-pass actor collisions.
    for (const runtime of [...runtimes.values()].sort((a, b) => a.id - b.id)) {
      const actor = actorMap.get(runtime.id);
      if (actor?.status !== "up") continue;
      const start = startPositions.get(runtime.id) ?? { x: actor.x, z: actor.z };
      const speed = Math.hypot(actor.x - start.x, actor.z - start.z) / DT;
      const input = inputs.get(runtime.id) ?? NEUTRAL;
      const brace = updateBrace(actor.braceTicks, {
        moveMagnitude: Math.hypot(input.moveX, input.moveY),
        speed,
        dashing: dashingThisTick.get(runtime.id) === true,
        canBrace: true,
      });
      actorMap.set(runtime.id, { ...actor, braceTicks: brace.ticks });
    }
    setActors(resolveActorCollisions(sortedActors(), geometry));
    syncPlayerPositions();

    // 7. Record enemy target history at this tick, then fire lantern volleys.
    history = recordEnemyHistory(history, tick, sortedActors());
    for (const runtime of [...runtimes.values()].sort((a, b) => a.id - b.id)) {
      const actor = actorMap.get(runtime.id);
      if (!actor) continue;
      const input = inputs.get(runtime.id) ?? NEUTRAL;
      const canFire =
        actor.status === "up" &&
        runtime.sim.dashTicksRemaining === 0 &&
        dashingThisTick.get(runtime.id) !== true;
      const fired = stepFireCooldown({
        cooldown: runtime.fireCooldown,
        canFire,
        fire: input.fire,
        interval: mods.fireInterval,
      });
      runtime.fireCooldown = fired.cooldown;
      if (!fired.fires) continue;
      const volley = resolveVolley({
        actors: sortedActors(),
        geometry,
        tick,
        shooterId: runtime.id,
        aimX: input.aimX,
        aimZ: input.aimY,
        facingX: actor.facingX,
        facingZ: actor.facingZ,
        viewTick: tick,
        history,
        modifiers: mods,
      });
      setActors(volley.actors);
      tickEvents.push(...volley.events);
    }
    recordDownedTransitions(tickEvents);
    syncPlayerPositions();

    // 8. Revive channels: anchor within 0.4 u, within 2.2 u of nearest downed ally, no stacking.
    const contributors = new Map<number, number[]>();
    for (const runtime of [...runtimes.values()].sort((a, b) => a.id - b.id)) {
      const actor = actorMap.get(runtime.id);
      if (actor?.status !== "up" || runtime.rechannelLock > 0) {
        runtime.reviveAnchor = null;
        continue;
      }
      const input = inputs.get(runtime.id) ?? NEUTRAL;
      if (!input.interact) {
        runtime.reviveAnchor = null;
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
        runtime.reviveAnchor = null;
        continue;
      }
      if (runtime.reviveAnchor !== null && runtime.reviveAnchor.targetId !== target.id) {
        runtime.reviveAnchor = null;
      }
      if (runtime.reviveAnchor === null) {
        runtime.reviveAnchor = { targetId: target.id, x: actor.x, z: actor.z };
      }
      const anchor = runtime.reviveAnchor;
      if (anchor === null) continue;
      const withinAnchor =
        Math.hypot(actor.x - anchor.x, actor.z - anchor.z) <= REVIVE_ANCHOR_RADIUS + 1e-9;
      if (!withinAnchor) continue;
      const list = contributors.get(target.id) ?? [];
      list.push(runtime.id);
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
      if (progress < reviveTicks) {
        reviveProgress.set(actor.id, progress);
        continue;
      }
      reviveProgress.delete(actor.id);
      const revivedHp = Math.max(1, roundHalfUp(actor.maxHp * mods.reviveHpPct));
      const revived: CombatActor = {
        ...setPlayerStatus(actor, "up", revivedHp),
        invulnerableTicks: Math.max(actor.invulnerableTicks, REVIVE_IFRAMES_TICKS),
        braceTicks: 0,
      };
      actorMap.set(actor.id, revived);
      const runtime = runtimes.get(actor.id);
      if (runtime) runtime.lastStatus = "up";
      const reviverId = Math.min(...helpers);
      tickEvents.push({
        type: "revive_complete",
        reviverId,
        targetId: actor.id,
        x: actor.x,
        z: actor.z,
      });
    }
    for (const runtime of runtimes.values()) {
      runtime.rechannelLock = Math.max(0, runtime.rechannelLock - 1);
      if (runtime.rechannelLock > 0 && runtime.reviveAnchor !== null) runtime.reviveAnchor = null;
    }

    // 9. Credit stats/events, invariants, and goal/wipe checks.
    creditEvents(playerStats, teamStats, tickEvents);
    for (const event of tickEvents) {
      eventCounts[event.type] = (eventCounts[event.type] ?? 0) + 1;
    }
    checkInvariants(tick);
    ticksRun = tick + 1;

    const liveEnemies = sortedActors().filter(
      (a) => a.faction === "enemy" && a.status === "up",
    ).length;
    const standingPlayers = sortedActors().filter(
      (a) => a.faction === "player" && a.status === "up",
    ).length;
    if (goal === "enemies_cleared" && liveEnemies === 0) {
      outcome = "goal";
      break;
    }
    if (goal === "complete_revive" && teamStats.revives > 0) {
      outcome = "goal";
      break;
    }
    if (standingPlayers === 0) {
      outcome = "wipe";
      break;
    }
  }

  const enemiesRemaining = sortedActors().filter(
    (a) => a.faction === "enemy" && a.status === "up",
  ).length;
  const players: HeadlessMatchPlayerReport[] = [...runtimes.values()]
    .sort((a, b) => a.id - b.id)
    .flatMap((runtime) => {
      const actor = actorMap.get(runtime.id);
      const stats = playerStats[runtime.id];
      if (!actor || !stats) return [];
      return [
        {
          id: runtime.id,
          policy: runtime.kind,
          x: actor.x,
          z: actor.z,
          hp: actor.hp,
          maxHp: actor.maxHp,
          status: actor.status,
          stats: { ...stats },
        },
      ];
    });
  const sortedEventCounts: Record<string, number> = {};
  for (const key of Object.keys(eventCounts).sort()) {
    sortedEventCounts[key] = eventCounts[key] ?? 0;
  }
  const team: TeamStats = { ...teamStats };
  const invariantViolations = [...violations].sort();
  const summary = {
    outcome,
    ticks: ticksRun,
    seed,
    inputDelayTicks: delay,
    players,
    team,
    enemiesRemaining,
    peakEnemies: initialEnemyCount,
    peakProjectiles: 0,
    eventCounts: sortedEventCounts,
    invariantViolations,
  };
  return { ...summary, goldenHash: hashValue(summary) };
}
