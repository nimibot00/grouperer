import { normalize2D } from "./aim.js";

export const COSMETIC_SHOT_TTL_MS = 120;
export const COSMETIC_SHOT_CAPACITY = 16;

export interface CosmeticShot {
  id: number;
  bornMs: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  active: boolean;
}

/** Fixed-size immediate provisional tracer pool (server events remain authoritative). */
export class CosmeticShotPool {
  readonly capacity: number;
  private readonly shots: CosmeticShot[];
  private cursor = 0;
  private nextId = 1;

  constructor(capacity = COSMETIC_SHOT_CAPACITY) {
    this.capacity = capacity;
    this.shots = Array.from({ length: capacity }, () => ({
      id: 0,
      bornMs: 0,
      x: 0,
      z: 0,
      dirX: 0,
      dirZ: -1,
      active: false,
    }));
  }

  add(
    nowMs: number,
    x: number,
    z: number,
    aimX: number,
    aimZ: number,
    facingX: number,
    facingZ: number,
  ): CosmeticShot {
    const dir = normalize2D(aimX, aimZ);
    const fallback = normalize2D(facingX, facingZ);
    const shot = this.shots[this.cursor] ?? this.shots[0];
    const slot =
      shot ??
      ({
        id: 0,
        bornMs: 0,
        x: 0,
        z: 0,
        dirX: 0,
        dirZ: -1,
        active: false,
      } satisfies CosmeticShot);
    slot.id = this.nextId;
    this.nextId += 1;
    slot.bornMs = nowMs;
    slot.x = x;
    slot.z = z;
    slot.dirX = dir.length > 0 ? dir.x : fallback.length > 0 ? fallback.x : 0;
    slot.dirZ = dir.length > 0 ? dir.z : fallback.length > 0 ? fallback.z : -1;
    slot.active = true;
    this.cursor = (this.cursor + 1) % this.capacity;
    return slot;
  }

  prune(nowMs: number): void {
    for (const shot of this.shots) {
      if (shot.active && nowMs - shot.bornMs > COSMETIC_SHOT_TTL_MS) shot.active = false;
    }
  }

  getActive(nowMs: number): readonly CosmeticShot[] {
    this.prune(nowMs);
    return this.shots.filter((shot) => shot.active);
  }

  forEach(nowMs: number, callback: (shot: CosmeticShot) => void): void {
    const deadline = nowMs - COSMETIC_SHOT_TTL_MS;
    for (const shot of this.shots) {
      if (shot.active && shot.bornMs >= deadline) callback(shot);
    }
  }

  clear(): void {
    for (const shot of this.shots) shot.active = false;
  }
}
