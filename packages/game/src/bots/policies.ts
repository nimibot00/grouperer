import { REVIVE_RADIUS } from "../balance.js";
import type { Rng } from "../rng.js";
import { createRng } from "../rng.js";
import {
  type BotDecision,
  type BotEnemyView,
  type BotObjectiveView,
  type BotPlayerView,
  type BotPolicy,
  type BotPolicyKind,
  type BotPolicyOptions,
  type BotTelegraphView,
  type BotView,
  NEUTRAL_BOT_DECISION,
} from "./types.js";

const AIM_JITTER_RAD = 0.035; // ~2 degrees when not using testOnlyAimbot
const PREFERRED_MIN_DIST = 4;
const PREFERRED_MAX_DIST = 7;
const SHOVE_DASH_DIST = 3.4;
const REVIVE_APPROACH_DIST = 2.1;
const OBJECTIVE_DEFAULT_STAND_RADIUS = 0.35;
const OBJECTIVE_INTERACT_RADIUS = 2.2;

interface Vec {
  readonly x: number;
  readonly z: number;
}

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function unit(x: number, z: number): Vec | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const len = Math.hypot(x, z);
  if (len <= 1e-9) return null;
  return { x: x / len, z: z / len };
}

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function decision(patch: Partial<BotDecision>): BotDecision {
  return {
    moveX: clampAxis(patch.moveX ?? 0),
    moveY: clampAxis(patch.moveY ?? 0),
    aimX: clampAxis(patch.aimX ?? 0),
    aimY: clampAxis(patch.aimY ?? 0),
    fire: patch.fire === true,
    dash: patch.dash === true,
    interact: patch.interact === true,
  };
}

function isLiveEnemy(enemy: BotEnemyView): boolean {
  return enemy.status === "up" && enemy.solid;
}

function nearestEnemy(view: BotView, self: BotPlayerView): BotEnemyView | null {
  let best: BotEnemyView | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const enemy of view.enemies) {
    if (!isLiveEnemy(enemy)) continue;
    const dist = distance(self.x, self.z, enemy.x, enemy.z);
    if (dist < bestDist || (dist === bestDist && best !== null && enemy.id < best.id)) {
      best = enemy;
      bestDist = dist;
    }
  }
  return best;
}

function nearestDownedAlly(view: BotView, self: BotPlayerView): BotPlayerView | null {
  let best: BotPlayerView | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const player of view.players) {
    if (player.id === self.id || player.status !== "downed") continue;
    const dist = distance(self.x, self.z, player.x, player.z);
    if (dist < bestDist || (dist === bestDist && best !== null && player.id < best.id)) {
      best = player;
      bestDist = dist;
    }
  }
  return best;
}

function dangerTelegraph(view: BotView, self: BotPlayerView): BotTelegraphView | null {
  const telegraphs = view.telegraphs;
  if (!telegraphs) return null;
  for (const t of telegraphs) {
    const dist = distance(self.x, self.z, t.x, t.z);
    if (dist <= t.radius + 0.05) return t;
  }
  return null;
}

function aimAt(
  self: BotPlayerView,
  target: BotEnemyView | null,
  rng: Rng,
  testOnlyAimbot: boolean,
): { aim: Vec | null; fire: boolean } {
  if (target === null) return { aim: null, fire: false };
  const dx = target.x - self.x;
  const dz = target.z - self.z;
  const dir = unit(dx, dz);
  if (dir === null) return { aim: null, fire: false };
  if (testOnlyAimbot) return { aim: dir, fire: true };
  const baseAngle = Math.atan2(dir.z, dir.x);
  const jitter = (rng.nextFloat() * 2 - 1) * AIM_JITTER_RAD;
  const angle = baseAngle + jitter;
  return { aim: { x: Math.cos(angle), z: Math.sin(angle) }, fire: true };
}

function moveToward(self: BotPlayerView, tx: number, tz: number, stopDist = 0): Vec | null {
  const dx = tx - self.x;
  const dz = tz - self.z;
  if (distance(self.x, self.z, tx, tz) <= stopDist) return null;
  return unit(dx, dz);
}

class IdlePolicy implements BotPolicy {
  readonly kind: BotPolicyKind = "idle";
  readonly testOnlyAimbot: boolean;

  constructor(testOnlyAimbot: boolean) {
    this.testOnlyAimbot = testOnlyAimbot;
  }

  decide(): BotDecision {
    return NEUTRAL_BOT_DECISION;
  }
}

class CombatPolicy implements BotPolicy {
  readonly kind: BotPolicyKind;
  readonly testOnlyAimbot: boolean;
  private readonly rng: Rng;
  private readonly strafeSign: number;

  constructor(kind: "fighter" | "team", options: BotPolicyOptions) {
    this.kind = kind;
    this.testOnlyAimbot = options.testOnlyAimbot === true;
    this.rng = options.rng ?? createRng(options.seed ?? `bot:${kind}`);
    this.strafeSign = this.rng.nextFloat() < 0.5 ? -1 : 1;
  }

  decide(view: BotView): BotDecision {
    const self = view.players.find((p) => p.id === view.selfId);
    if (self?.status !== "up") return NEUTRAL_BOT_DECISION;

    const enemy = nearestEnemy(view, self);
    const { aim, fire } = aimAt(self, enemy, this.rng, this.testOnlyAimbot);
    const aimFields = aim ? { aimX: aim.x, aimY: aim.z } : {};

    // 1. Dash out of a telegraphed ground danger if possible; otherwise move away.
    const danger = dangerTelegraph(view, self);
    if (danger !== null) {
      const away = unit(self.x - danger.x, self.z - danger.z) ?? {
        x: self.facingX,
        z: self.facingZ,
      };
      const fallbackAway = unit(away.x, away.z) ?? { x: 0, z: -1 };
      const canDash = self.dashCooldownTicks === 0 && self.dashTicksRemaining === 0;
      return decision({
        moveX: fallbackAway.x,
        moveY: fallbackAway.z,
        ...aimFields,
        fire,
        dash: canDash,
        interact: false,
      });
    }

    // 2. Revive behavior.
    const downed = nearestDownedAlly(view, self);
    if (downed !== null) {
      const d = distance(self.x, self.z, downed.x, downed.z);
      const shouldRevive = this.kind === "team" || enemy === null || d <= REVIVE_RADIUS;
      if (shouldRevive) {
        if (d <= REVIVE_APPROACH_DIST) {
          return decision({ ...aimFields, fire, interact: true });
        }
        const dir = moveToward(self, downed.x, downed.z, REVIVE_APPROACH_DIST);
        return decision({
          ...(dir ? { moveX: dir.x, moveY: dir.z } : {}),
          ...aimFields,
          fire,
          interact: false,
        });
      }
    }

    // 3. Team objective behavior (rune pads, ember delivery, defend body-block lane).
    if (this.kind === "team" && view.objective !== undefined) {
      const objective = view.objective;
      const dir = this.objectiveMove(self, objective);
      const dist = distance(self.x, self.z, objective.targetX, objective.targetZ);
      const interact = objective.interact === true && dist <= OBJECTIVE_INTERACT_RADIUS;
      const canDash = self.dashCooldownTicks === 0 && self.dashTicksRemaining === 0;
      const wantsShoveDash =
        enemy !== null && distance(self.x, self.z, enemy.x, enemy.z) <= SHOVE_DASH_DIST && canDash;
      const shoveDir = wantsShoveDash && enemy ? unit(enemy.x - self.x, enemy.z - self.z) : null;
      if (shoveDir !== null && interact === false) {
        return decision({
          moveX: shoveDir.x,
          moveY: shoveDir.z,
          ...aimFields,
          fire,
          dash: true,
          interact: false,
        });
      }
      return decision({
        ...(dir ? { moveX: dir.x, moveY: dir.z } : {}),
        ...aimFields,
        fire,
        dash: false,
        interact,
      });
    }

    // 4. Fighter combat: kite, shove-dash, shoot.
    if (enemy === null) return decision(aimFields);
    const dx = enemy.x - self.x;
    const dz = enemy.z - self.z;
    const dist = distance(self.x, self.z, enemy.x, enemy.z);
    const dir = unit(dx, dz) ?? { x: self.facingX, z: self.facingZ };
    const canDash = self.dashCooldownTicks === 0 && self.dashTicksRemaining === 0;
    if (dist <= SHOVE_DASH_DIST && canDash) {
      const shoveDir = unit(dx, dz);
      if (shoveDir !== null) {
        return decision({
          moveX: shoveDir.x,
          moveY: shoveDir.z,
          ...aimFields,
          fire,
          dash: true,
          interact: false,
        });
      }
    }
    let move: Vec | null;
    if (dist > PREFERRED_MAX_DIST) {
      move = dir;
    } else if (dist < PREFERRED_MIN_DIST) {
      move = { x: -dir.x, z: -dir.z };
    } else {
      move = { x: -dir.z * this.strafeSign, z: dir.x * this.strafeSign };
    }
    return decision({
      ...(move ? { moveX: move.x, moveY: move.z } : {}),
      ...aimFields,
      fire,
      dash: false,
      interact: false,
    });
  }

  private objectiveMove(self: BotPlayerView, objective: BotObjectiveView): Vec | null {
    const standRadius = objective.standRadius ?? OBJECTIVE_DEFAULT_STAND_RADIUS;
    if (objective.kind === "defend" && objective.standRadius === undefined) {
      return moveToward(self, objective.targetX, objective.targetZ, 0.2);
    }
    return moveToward(self, objective.targetX, objective.targetZ, standRadius);
  }
}

export function createBotPolicy(kind: BotPolicyKind, options: BotPolicyOptions = {}): BotPolicy {
  if (kind === "idle") return new IdlePolicy(options.testOnlyAimbot === true);
  return new CombatPolicy(kind, options);
}

export function createBotPolicies(
  configs: readonly {
    readonly id: number;
    readonly policy?: BotPolicyKind;
    readonly seed?: string;
    readonly testOnlyAimbot?: boolean;
  }[],
  runSeed: string,
): Map<number, BotPolicy> {
  const map = new Map<number, BotPolicy>();
  for (const config of configs) {
    const kind = config.policy ?? "fighter";
    map.set(
      config.id,
      createBotPolicy(kind, {
        seed: config.seed ?? `${runSeed}:bot:${config.id}:${kind}`,
        testOnlyAimbot: config.testOnlyAimbot === true,
      }),
    );
  }
  return map;
}
