import { EPSILON } from "./constants.js";

export interface RectBounds {
  readonly halfW: number;
  readonly halfD: number;
}

export interface StaticCircle {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface StaticGeometry {
  readonly bounds: RectBounds;
  readonly circles: readonly StaticCircle[];
}

export interface StaticResolution {
  readonly x: number;
  readonly z: number;
  /** True when bounds or a static circle corrected the position. */
  readonly hit: boolean;
}

export interface RaycastHit {
  /** Distance along the ray (<= maxDist) to the nearest static obstruction. */
  readonly distance: number;
  readonly kind: "bounds" | "circle" | null;
  readonly circleIndex: number | null;
}

const MAX_STATIC_PASSES = 8;

/**
 * Clamp a circle of `radius` to rectangular bounds and push it out of static circles.
 * Deterministic; used identically by client prediction and the authoritative server.
 */
export function resolveStatic(
  x: number,
  z: number,
  radius: number,
  geometry: StaticGeometry,
): StaticResolution {
  const { halfW, halfD } = geometry.bounds;
  const minX = -halfW + radius;
  const maxX = halfW - radius;
  const minZ = -halfD + radius;
  const maxZ = halfD - radius;

  let px = x;
  let pz = z;
  let hit = false;

  const clampToBounds = (): void => {
    const cx = clamp(px, minX, maxX);
    const cz = clamp(pz, minZ, maxZ);
    if (cx !== px || cz !== pz) hit = true;
    px = cx;
    pz = cz;
  };

  clampToBounds();

  for (let pass = 0; pass < MAX_STATIC_PASSES; pass += 1) {
    let corrected = false;
    for (const circle of geometry.circles) {
      const dx = px - circle.x;
      const dz = pz - circle.z;
      const minDist = circle.r + radius;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;
      const dist = Math.sqrt(distSq);
      const nx = dist > EPSILON ? dx / dist : 1;
      const nz = dist > EPSILON ? dz / dist : 0;
      px = circle.x + nx * minDist;
      pz = circle.z + nz * minDist;
      hit = true;
      corrected = true;
    }
    clampToBounds();
    if (!corrected) break;
  }

  return { x: px, z: pz, hit };
}

/**
 * Raycast from `(originX, originZ)` along a normalized direction against static geometry.
 * The returned distance is clamped to `maxDist`; `kind: null` means unobstructed to maxDist.
 */
export function raycastStatic(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  maxDist: number,
  geometry: StaticGeometry,
): RaycastHit {
  const len = Math.hypot(dirX, dirZ);
  if (len <= EPSILON || maxDist <= 0) {
    return { distance: Math.max(0, maxDist), kind: null, circleIndex: null };
  }
  const dx = dirX / len;
  const dz = dirZ / len;
  let best = maxDist;
  let kind: "bounds" | "circle" | null = null;
  let circleIndex: number | null = null;

  // Bounds (origin is expected inside; handle the generic case via slab entry/exit).
  const { halfW, halfD } = geometry.bounds;
  let tEnter = Number.NEGATIVE_INFINITY;
  let tExit = Number.POSITIVE_INFINITY;
  let boundsMiss = false;
  for (const [origin, dir, half] of [
    [originX, dx, halfW],
    [originZ, dz, halfD],
  ] as const) {
    if (Math.abs(dir) <= EPSILON) {
      if (origin < -half || origin > half) boundsMiss = true;
      continue;
    }
    let t1 = (-half - origin) / dir;
    let t2 = (half - origin) / dir;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tEnter = Math.max(tEnter, t1);
    tExit = Math.min(tExit, t2);
    if (tEnter > tExit) boundsMiss = true;
  }
  if (!boundsMiss) {
    // If the origin is inside the rectangle, use the exit distance; otherwise the entry.
    const t = tEnter >= 0 ? tEnter : tExit;
    if (t >= 0 && t <= maxDist && t < best) {
      best = t;
      kind = "bounds";
      circleIndex = null;
    }
  }

  // Static circles.
  for (let i = 0; i < geometry.circles.length; i += 1) {
    const circle = geometry.circles[i];
    if (circle === undefined) continue;
    const ocX = originX - circle.x;
    const ocZ = originZ - circle.z;
    const b = ocX * dx + ocZ * dz;
    const c = ocX * ocX + ocZ * ocZ - circle.r * circle.r;
    const disc = b * b - c;
    if (disc < 0) continue;
    const sqrtDisc = Math.sqrt(disc);
    const tEnter = -b - sqrtDisc;
    const tExit = -b + sqrtDisc;
    const t = tEnter >= 0 ? tEnter : tExit >= 0 ? 0 : -1;
    if (t < 0 || t > maxDist) continue;
    if (t < best - EPSILON || (Math.abs(t - best) <= EPSILON && kind === null)) {
      best = t;
      kind = "circle";
      circleIndex = i;
    }
  }

  return { distance: Math.max(0, best), kind, circleIndex };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
