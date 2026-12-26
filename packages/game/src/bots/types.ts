import type { StaticGeometry } from "@grouperer/sim";
import type { ActorKind, ActorStatus, CombatActor } from "../actors.js";
import type { Rng } from "../rng.js";

export type BotPolicyKind = "idle" | "fighter" | "team";

/** Bot decision in protocol InputFrame terms (moveY/aimY are ground-plane Z). */
export interface BotDecision {
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly fire: boolean;
  readonly dash: boolean;
  readonly interact: boolean;
}

export const NEUTRAL_BOT_DECISION: Readonly<BotDecision> = Object.freeze({
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  fire: false,
  dash: false,
  interact: false,
});

export interface BotPlayerView {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: ActorStatus;
  readonly solid: boolean;
  readonly facingX: number;
  readonly facingZ: number;
  readonly invulnerableTicks: number;
  readonly braceTicks: number;
  readonly dashCooldownTicks: number;
  readonly dashTicksRemaining: number;
  readonly dashIFrameTicksRemaining: number;
  readonly kbX: number;
  readonly kbZ: number;
}

export interface BotEnemyView {
  readonly id: number;
  readonly kind: ActorKind;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: ActorStatus;
  readonly solid: boolean;
  readonly launchedBy: number | null;
  readonly launchTicksRemaining: number;
  readonly windupTicksRemaining: number;
}

/** Ground danger circle (slam/charge/boss telegraph) the bot should dash out of. */
export interface BotTelegraphView {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** Objective target for team bots (F-032 wires full run objectives into this). */
export interface BotObjectiveView {
  readonly kind: "rune" | "ember" | "defend";
  readonly targetX: number;
  readonly targetZ: number;
  readonly interact?: boolean;
  readonly standRadius?: number;
}

/** Full read-only world snapshot for bots (C8 §2; never wire data). */
export interface BotView {
  readonly tick: number;
  readonly selfId: number;
  readonly players: readonly BotPlayerView[];
  readonly enemies: readonly BotEnemyView[];
  readonly geometry: StaticGeometry;
  readonly telegraphs?: readonly BotTelegraphView[];
  readonly objective?: BotObjectiveView;
}

export interface BotPolicyOptions {
  /** Seed for deterministic tie-breaking / aim jitter. */
  readonly seed?: string;
  /** Test-only perfect aim (never enable in production server). */
  readonly testOnlyAimbot?: boolean;
  /** Optional pre-created seeded RNG (takes precedence over seed). */
  readonly rng?: Rng;
}

export interface BotPolicy {
  readonly kind: BotPolicyKind;
  readonly testOnlyAimbot: boolean;
  decide(view: BotView): BotDecision;
}

export function botPlayerView(
  actor: Readonly<CombatActor>,
  dash: {
    readonly dashCooldownTicks: number;
    readonly dashTicksRemaining: number;
    readonly dashIFrameTicksRemaining: number;
  },
): BotPlayerView {
  return {
    id: actor.id,
    x: actor.x,
    z: actor.z,
    radius: actor.radius,
    hp: actor.hp,
    maxHp: actor.maxHp,
    status: actor.status,
    solid: actor.solid,
    facingX: actor.facingX,
    facingZ: actor.facingZ,
    invulnerableTicks: actor.invulnerableTicks,
    braceTicks: actor.braceTicks,
    dashCooldownTicks: dash.dashCooldownTicks,
    dashTicksRemaining: dash.dashTicksRemaining,
    dashIFrameTicksRemaining: dash.dashIFrameTicksRemaining,
    kbX: actor.kbX,
    kbZ: actor.kbZ,
  };
}

export function botEnemyView(actor: Readonly<CombatActor>): BotEnemyView {
  return {
    id: actor.id,
    kind: actor.kind,
    x: actor.x,
    z: actor.z,
    radius: actor.radius,
    hp: actor.hp,
    maxHp: actor.maxHp,
    status: actor.status,
    solid: actor.solid,
    launchedBy: actor.launchedBy,
    launchTicksRemaining: actor.launchTicksRemaining,
    windupTicksRemaining: 0,
  };
}
