export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PointerRay {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

export interface PointerAimResult {
  readonly aimX: number;
  readonly aimY: number;
  readonly pointX: number;
  readonly pointZ: number;
  readonly usesFacing: boolean;
}

export function normalize2D(x: number, z: number): { x: number; z: number; length: number } {
  const length = Math.hypot(x, z);
  if (!Number.isFinite(length) || length <= 1e-6) return { x: 0, z: 0, length: 0 };
  return { x: x / length, z: z / length, length };
}

/** Intersect a camera ray with the ground plane y = 0. */
export function groundPointFromRay(ray: PointerRay | null): GroundPoint | null {
  if (ray === null) return null;
  const { origin, direction } = ray;
  if (!Number.isFinite(direction.y) || Math.abs(direction.y) < 1e-6) return null;
  const t = -origin.y / direction.y;
  if (!Number.isFinite(t) || t < 0) return null;
  const x = origin.x + direction.x * t;
  const z = origin.z + direction.z * t;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

export interface PointerAimOptions {
  readonly point: GroundPoint | null;
  readonly playerX: number;
  readonly playerZ: number;
  readonly facingX: number;
  readonly facingZ: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly keepRadius?: number;
}

/**
 * Convert a ground point to a unit aim direction clamped to the room-friendly aim box.
 * Inside 0.25 u of the player, or with no valid pointer, keep the current facing (C2 section 3).
 */
export function pointerAim(options: PointerAimOptions): PointerAimResult {
  const keepRadius = options.keepRadius ?? 0.25;
  const facing = normalize2D(options.facingX, options.facingZ);
  const fallbackX = facing.length > 0 ? facing.x : 0;
  const fallbackZ = facing.length > 0 ? facing.z : -1;
  if (options.point === null) {
    return {
      aimX: fallbackX,
      aimY: fallbackZ,
      pointX: options.playerX + fallbackX,
      pointZ: options.playerZ + fallbackZ,
      usesFacing: true,
    };
  }
  const px = Math.max(-options.halfW - 1, Math.min(options.halfW + 1, options.point.x));
  const pz = Math.max(-options.halfD - 2, Math.min(options.halfD + 1, options.point.z));
  const dx = px - options.playerX;
  const dz = pz - options.playerZ;
  const distance = Math.hypot(dx, dz);
  if (distance <= keepRadius) {
    return {
      aimX: fallbackX,
      aimY: fallbackZ,
      pointX: options.playerX + fallbackX,
      pointZ: options.playerZ + fallbackZ,
      usesFacing: true,
    };
  }
  const dir = normalize2D(dx, dz);
  return {
    aimX: dir.x,
    aimY: dir.z,
    pointX: px,
    pointZ: pz,
    usesFacing: false,
  };
}

export interface StickVector {
  readonly x: number;
  readonly y: number;
  readonly active: boolean;
}

/** Move-stick vector: dead zone 0.15 of radius, magnitude clamped to 1. */
export function moveStickVector(dx: number, dy: number, radius = 56, deadzone = 0.15): StickVector {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || radius <= 0) {
    return { x: 0, y: 0, active: false };
  }
  const magnitude = Math.hypot(dx, dy);
  const normalized = magnitude / radius;
  if (normalized < deadzone || magnitude <= 1e-6) return { x: 0, y: 0, active: false };
  const scale = Math.min(1, normalized) / magnitude;
  return { x: dx * scale, y: dy * scale, active: true };
}

/** Aim-stick vector: dead zone 0.15 of radius, normalized direction when active. */
export function aimStickVector(dx: number, dy: number, radius = 56, deadzone = 0.15): StickVector {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || radius <= 0) {
    return { x: 0, y: 0, active: false };
  }
  const magnitude = Math.hypot(dx, dy);
  if (magnitude / radius < deadzone || magnitude <= 1e-6) {
    return { x: 0, y: 0, active: false };
  }
  return { x: dx / magnitude, y: dy / magnitude, active: true };
}

/** Clamp a raw axis value to [-1, 1] for the wire InputFrame. */
export function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}
