import type {
  EnemyTuple,
  GameFrame,
  ObjectiveState,
  PlayerTuple,
  ProjectileTuple,
  RoomSubPhase,
} from "@grouperer/protocol";

export const FRAME_RING_TICKS = 16;
export const INTERPOLATION_DELAY_TICKS = 2;
export const STARVE_HOLD_MS = 150;
export const MAX_SAMPLED_PLAYERS = 4;
export const MAX_SAMPLED_ENEMIES = 40;
export const MAX_SAMPLED_PROJECTILES = 64;

export interface SampledPlayer {
  id: number;
  x: number;
  z: number;
  aimX: number;
  aimZ: number;
  hp: number;
  maxHp: number;
  status: number;
  flags: number;
  dashCooldown: number;
  reviveProgress: number;
  bleedout: number;
}

export interface SampledEnemy {
  id: number;
  kind: number;
  x: number;
  z: number;
  facingX: number;
  facingZ: number;
  hp: number;
  maxHp: number;
  fsm: number;
  windup: number;
  flags: number;
}

export interface SampledProjectile {
  id: number;
  kind: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  ttl: number;
}

export interface SampledState {
  valid: boolean;
  epoch: number;
  tick: number;
  subPhase: RoomSubPhase;
  objective: ObjectiveState | null;
  lowerTick: number;
  upperTick: number;
  alpha: number;
  held: boolean;
  playerCount: number;
  players: SampledPlayer[];
  enemyCount: number;
  enemies: SampledEnemy[];
  projectileCount: number;
  projectiles: SampledProjectile[];
}

function emptyPlayer(): SampledPlayer {
  return {
    id: 0,
    x: 0,
    z: 0,
    aimX: 0,
    aimZ: -1,
    hp: 0,
    maxHp: 0,
    status: 0,
    flags: 0,
    dashCooldown: 0,
    reviveProgress: 0,
    bleedout: 0,
  };
}
function emptyEnemy(): SampledEnemy {
  return {
    id: 0,
    kind: 0,
    x: 0,
    z: 0,
    facingX: 0,
    facingZ: -1,
    hp: 0,
    maxHp: 0,
    fsm: 0,
    windup: 0,
    flags: 0,
  };
}
function emptyProjectile(): SampledProjectile {
  return { id: 0, kind: 0, x: 0, z: 0, vx: 0, vz: 0, ttl: 0 };
}

/** Preallocate the sampled output pools used every render frame (no per-frame allocation). */
export function createSampledState(): SampledState {
  return {
    valid: false,
    epoch: 0,
    tick: 0,
    subPhase: "intro",
    objective: null,
    lowerTick: 0,
    upperTick: 0,
    alpha: 0,
    held: false,
    playerCount: 0,
    players: Array.from({ length: MAX_SAMPLED_PLAYERS }, emptyPlayer),
    enemyCount: 0,
    enemies: Array.from({ length: MAX_SAMPLED_ENEMIES }, emptyEnemy),
    projectileCount: 0,
    projectiles: Array.from({ length: MAX_SAMPLED_PROJECTILES }, emptyProjectile),
  };
}

interface FrameEntry {
  frame: GameFrame;
  arrivalMs: number;
}

export interface FrameBufferSnapshot {
  readonly epoch: number;
  readonly latestTick: number;
  readonly latestArrivalMs: number;
  readonly size: number;
}

/** Fixed-size 16-tick frame ring with epoch monotonicity and starvation hold (C2 section 6). */
export class FrameBuffer {
  readonly capacity: number;
  private entries: FrameEntry[] = [];
  private epoch = -1;
  private lastArrivalMs = 0;

  constructor(capacity = FRAME_RING_TICKS) {
    this.capacity = capacity;
  }

  reset(): void {
    this.entries = [];
    this.epoch = -1;
    this.lastArrivalMs = 0;
  }

  push(frame: GameFrame, arrivalMs: number): boolean {
    if (frame.e < this.epoch) return false;
    if (frame.e > this.epoch) {
      this.entries = [];
      this.epoch = frame.e;
    }
    const last = this.entries[this.entries.length - 1];
    if (last !== undefined && frame.t < last.frame.t) return false;
    if (last !== undefined && frame.t === last.frame.t) {
      this.entries[this.entries.length - 1] = { frame, arrivalMs };
      this.lastArrivalMs = arrivalMs;
      return true;
    }
    this.entries.push({ frame, arrivalMs });
    if (this.entries.length > this.capacity) this.entries.shift();
    this.lastArrivalMs = arrivalMs;
    return true;
  }

  getEpoch(): number {
    return this.epoch;
  }

  latest(): GameFrame | null {
    return this.entries[this.entries.length - 1]?.frame ?? null;
  }

  latestTick(): number {
    return this.entries[this.entries.length - 1]?.frame.t ?? 0;
  }

  latestArrivalMs(): number {
    return this.lastArrivalMs;
  }

  renderTick(): number {
    return Math.max(0, this.latestTick() - INTERPOLATION_DELAY_TICKS);
  }

  size(): number {
    return this.entries.length;
  }

  snapshot(): FrameBufferSnapshot {
    return {
      epoch: this.epoch,
      latestTick: this.latestTick(),
      latestArrivalMs: this.lastArrivalMs,
      size: this.entries.length,
    };
  }

  private bracket(renderTick: number): { lower: FrameEntry; upper: FrameEntry } | null {
    let lower: FrameEntry | null = null;
    let upper: FrameEntry | null = null;
    for (const entry of this.entries) {
      if (entry.frame.t <= renderTick) {
        if (lower === null || entry.frame.t > lower.frame.t) lower = entry;
      } else if (upper === null || entry.frame.t < upper.frame.t) {
        upper = entry;
      }
    }
    if (lower === null) return null;
    return { lower, upper: upper ?? lower };
  }

  /**
   * Sample interpolated positions for the render tick (latest − 2 ticks, clamped >= 0).
   * Writes into the preallocated `out` pools. Returns false when no frame is available.
   */
  sample(nowMs: number, out: SampledState, explicitRenderTick?: number): boolean {
    const latest = this.latest();
    if (latest === null) {
      out.valid = false;
      return false;
    }
    const renderTick =
      explicitRenderTick !== undefined
        ? Math.max(0, explicitRenderTick)
        : Math.max(0, latest.t - INTERPOLATION_DELAY_TICKS);
    const starved = nowMs - this.lastArrivalMs > STARVE_HOLD_MS;
    const bracket = starved ? null : this.bracket(renderTick);
    const lowerFrame = bracket?.lower ?? null;
    const effectiveLower = lowerFrame?.frame ?? latest;
    const effectiveUpper =
      starved || lowerFrame === null ? latest : (bracket?.upper.frame ?? latest);
    const lowerTick = effectiveLower.t;
    const upperTick = effectiveUpper.t;
    const alpha =
      upperTick === lowerTick
        ? 0
        : Math.max(0, Math.min(1, (renderTick - lowerTick) / (upperTick - lowerTick)));

    out.valid = true;
    out.epoch = effectiveLower.e;
    out.tick = renderTick;
    out.subPhase = effectiveLower.s;
    out.objective = effectiveLower.o;
    out.lowerTick = lowerTick;
    out.upperTick = upperTick;
    out.alpha = alpha;
    out.held = starved || lowerFrame === null;

    // Players
    let playerCount = 0;
    const players = effectiveLower.p;
    for (let index = 0; index < players.length && playerCount < MAX_SAMPLED_PLAYERS; index += 1) {
      const a = players[index];
      if (a === undefined) continue;
      const b = findUpperTuple(effectiveUpper.p, a[0]) ?? a;
      copyPlayer(a, b, alpha, out.players[playerCount] ?? emptyPlayer());
      playerCount += 1;
    }
    out.playerCount = playerCount;

    // Enemies
    let enemyCount = 0;
    for (const a of effectiveLower.n) {
      if (enemyCount >= MAX_SAMPLED_ENEMIES) break;
      const b = findUpperEnemy(effectiveUpper.n, a[0]) ?? a;
      copyEnemy(a, b, alpha, out.enemies[enemyCount] ?? emptyEnemy());
      enemyCount += 1;
    }
    out.enemyCount = enemyCount;

    // Projectiles
    let projectileCount = 0;
    for (const a of effectiveLower.b) {
      if (projectileCount >= MAX_SAMPLED_PROJECTILES) break;
      const b = findUpperProjectile(effectiveUpper.b, a[0]) ?? a;
      copyProjectile(a, b, alpha, out.projectiles[projectileCount] ?? emptyProjectile());
      projectileCount += 1;
    }
    out.projectileCount = projectileCount;

    return true;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function findUpperTuple(tuples: readonly PlayerTuple[], id: number): PlayerTuple | undefined {
  for (const tuple of tuples) if (tuple[0] === id) return tuple;
  return undefined;
}
function findUpperEnemy(tuples: readonly EnemyTuple[], id: number): EnemyTuple | undefined {
  for (const tuple of tuples) if (tuple[0] === id) return tuple;
  return undefined;
}
function findUpperProjectile(
  tuples: readonly ProjectileTuple[],
  id: number,
): ProjectileTuple | undefined {
  for (const tuple of tuples) if (tuple[0] === id) return tuple;
  return undefined;
}

function copyPlayer(a: PlayerTuple, b: PlayerTuple, t: number, out: SampledPlayer): void {
  out.id = a[0];
  out.x = lerp(a[1], b[1], t);
  out.z = lerp(a[2], b[2], t);
  out.aimX = a[3];
  out.aimZ = a[4];
  out.hp = a[5];
  out.maxHp = a[6];
  out.status = a[7];
  out.flags = a[8];
  out.dashCooldown = a[9];
  out.reviveProgress = a[10];
  out.bleedout = a[11];
}

function copyEnemy(a: EnemyTuple, b: EnemyTuple, t: number, out: SampledEnemy): void {
  out.id = a[0];
  out.kind = a[1];
  out.x = lerp(a[2], b[2], t);
  out.z = lerp(a[3], b[3], t);
  out.facingX = a[4];
  out.facingZ = a[5];
  out.hp = a[6];
  out.maxHp = a[7];
  out.fsm = a[8];
  out.windup = a[9];
  out.flags = a[10];
}

function copyProjectile(
  a: ProjectileTuple,
  b: ProjectileTuple,
  t: number,
  out: SampledProjectile,
): void {
  out.id = a[0];
  out.kind = a[1];
  out.x = lerp(a[2], b[2], t);
  out.z = lerp(a[3], b[3], t);
  out.vx = a[4];
  out.vz = a[5];
  out.ttl = a[6];
}
