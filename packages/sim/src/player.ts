import {
  BRACE_MOVE_EPSILON,
  BRACE_STILL_SPEED,
  BRACE_STILL_TICKS,
  DASH_COOLDOWN_TICKS,
  DASH_IFRAME_TICKS,
  DASH_MOVE_EPSILON,
  DASH_SPEED,
  DASH_TICKS,
  DT,
  EMBER_CARRY_SPEED_MULT,
  EPSILON,
  PLAYER_MOVE_SPEED,
  PLAYER_RADIUS,
} from "./constants.js";
import type { StaticGeometry } from "./geometry.js";
import { clamp, resolveStatic } from "./geometry.js";

export interface PlayerSimInput {
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  dash: boolean;
}

export interface PlayerSimModifiers {
  /** Multiplier on base walk speed (Big Boots etc.). Dash distance is unaffected. */
  readonly moveSpeedMult?: number;
  /** Carrying an ember applies the 0.85 speed multiplier and is separate from buffs. */
  readonly carryEmber?: boolean;
}

export interface PlayerSimState {
  x: number;
  z: number;
  facingX: number;
  facingZ: number;
  /** Remaining dash movement ticks (4 down to 0). */
  dashTicksRemaining: number;
  /** Remaining dash invulnerability ticks (5 down to 0). */
  dashIFrameTicksRemaining: number;
  /** Ticks until dash may start again (0 = ready). */
  dashCooldownTicks: number;
  dashDirX: number;
  dashDirZ: number;
}

export interface PlayerStepResult {
  state: PlayerSimState;
  startedDash: boolean;
  /** True when bounds/static circles corrected this tick's movement. */
  hitStatic: boolean;
  movedX: number;
  movedZ: number;
  /** Displacement requested before static correction (use for speed-cap invariants). */
  intendedX: number;
  intendedZ: number;
  /** Actual displacement / DT after static correction. */
  speed: number;
}

export interface BraceState {
  ticks: number;
  braced: boolean;
}

export function createPlayerSimState(init: Partial<PlayerSimState> = {}): PlayerSimState {
  return {
    x: init.x ?? 0,
    z: init.z ?? 0,
    facingX: init.facingX ?? 0,
    facingZ: init.facingZ ?? -1,
    dashTicksRemaining: init.dashTicksRemaining ?? 0,
    dashIFrameTicksRemaining: init.dashIFrameTicksRemaining ?? 0,
    dashCooldownTicks: init.dashCooldownTicks ?? 0,
    dashDirX: init.dashDirX ?? 0,
    dashDirZ: init.dashDirZ ?? -1,
  };
}

export function isDashing(state: PlayerSimState): boolean {
  return state.dashTicksRemaining > 0;
}

export function isDashInvulnerable(state: PlayerSimState): boolean {
  return state.dashIFrameTicksRemaining > 0;
}

/**
 * Update bracing (C1 section 2): braced after 4 consecutive ticks with no move input,
 * actual speed < 0.2 u/s, not dashing and not disabled (downed/out/channel?).
 */
export function updateBrace(
  previousTicks: number,
  conditions: { moveMagnitude: number; speed: number; dashing: boolean; canBrace: boolean },
): BraceState {
  const qualifies =
    conditions.canBrace &&
    !conditions.dashing &&
    conditions.moveMagnitude < BRACE_MOVE_EPSILON &&
    conditions.speed < BRACE_STILL_SPEED;
  const ticks = qualifies ? previousTicks + 1 : 0;
  return { ticks, braced: ticks >= BRACE_STILL_TICKS };
}

function finiteClamped(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(value, min, max);
}

function normalize(x: number, z: number): { x: number; z: number; length: number } {
  const length = Math.hypot(x, z);
  if (length <= EPSILON) return { x: 0, z: 0, length: 0 };
  return { x: x / length, z: z / length, length };
}

/**
 * Advance one player by one fixed tick against static geometry only (C1/C2).
 * Actor collisions, knockback, damage and carry/downed state are layered by the server.
 */
export function stepPlayer(
  state: Readonly<PlayerSimState>,
  input: PlayerSimInput,
  geometry: StaticGeometry,
  modifiers: PlayerSimModifiers = {},
): PlayerStepResult {
  const next: PlayerSimState = { ...state };
  const moveMult = Number.isFinite(modifiers.moveSpeedMult)
    ? Math.max(0, modifiers.moveSpeedMult ?? 1)
    : 1;
  const carryMult = modifiers.carryEmber === true ? EMBER_CARRY_SPEED_MULT : 1;

  // Clamp per axis, then normalize the vector if its magnitude exceeds 1.
  let moveX = finiteClamped(input.moveX, -1, 1);
  let moveZ = finiteClamped(input.moveZ, -1, 1);
  const moveNormalized = normalize(moveX, moveZ);
  if (moveNormalized.length > 1) {
    moveX = moveNormalized.x;
    moveZ = moveNormalized.z;
  }
  const moveUnit = normalize(moveX, moveZ);

  const aimX = finiteClamped(input.aimX, -1, 1);
  const aimZ = finiteClamped(input.aimZ, -1, 1);
  const aimUnit = normalize(aimX, aimZ);
  if (aimUnit.length > EPSILON) {
    next.facingX = aimUnit.x;
    next.facingZ = aimUnit.z;
  }

  let startedDash = false;
  if (next.dashTicksRemaining === 0 && input.dash && next.dashCooldownTicks === 0) {
    const useMove = moveUnit.length >= DASH_MOVE_EPSILON;
    const facingUnit = normalize(next.facingX, next.facingZ);
    const dirX = useMove ? moveUnit.x : facingUnit.length > EPSILON ? facingUnit.x : 0;
    const dirZ = useMove ? moveUnit.z : facingUnit.length > EPSILON ? facingUnit.z : -1;
    next.dashDirX = dirX;
    next.dashDirZ = dirZ;
    next.dashTicksRemaining = DASH_TICKS;
    next.dashIFrameTicksRemaining = DASH_IFRAME_TICKS;
    next.dashCooldownTicks = DASH_COOLDOWN_TICKS;
    startedDash = true;
  }

  const oldX = next.x;
  const oldZ = next.z;
  const dashingThisTick = next.dashTicksRemaining > 0;
  if (dashingThisTick) {
    next.x += next.dashDirX * DASH_SPEED * DT;
    next.z += next.dashDirZ * DASH_SPEED * DT;
  } else {
    const speed = PLAYER_MOVE_SPEED * moveMult * carryMult;
    next.x += moveUnit.x * speed * DT;
    next.z += moveUnit.z * speed * DT;
  }
  const intendedX = next.x - oldX;
  const intendedZ = next.z - oldZ;

  const resolved = resolveStatic(next.x, next.z, PLAYER_RADIUS, geometry);
  next.x = resolved.x;
  next.z = resolved.z;

  if (next.dashTicksRemaining > 0) next.dashTicksRemaining -= 1;
  if (next.dashIFrameTicksRemaining > 0) next.dashIFrameTicksRemaining -= 1;
  if (next.dashCooldownTicks > 0) next.dashCooldownTicks -= 1;

  const movedX = next.x - oldX;
  const movedZ = next.z - oldZ;
  return {
    state: next,
    startedDash,
    hitStatic: resolved.hit,
    movedX,
    movedZ,
    intendedX,
    intendedZ,
    speed: Math.hypot(movedX, movedZ) / DT,
  };
}
