import { ENEMY_FLAG_BITS } from "@grouperer/protocol";
import { ENEMY_KIND_COLOR, PROJECTILE_COLOR } from "./palette.js";

export const ENEMY_CAPACITY = 40;
export const PROJECTILE_CAPACITY = 64;

export interface EnemyProfile {
  readonly name: string;
  readonly hoverY: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  readonly barY: number;
}

export const ENEMY_PROFILES: Readonly<Record<number, EnemyProfile>> = {
  1: { name: "Gloomling", hoverY: 0.46, scaleX: 1, scaleY: 0.8, scaleZ: 1, barY: 1.15 },
  2: { name: "Skitter", hoverY: 0.44, scaleX: 0.85, scaleY: 1, scaleZ: 1.15, barY: 1.1 },
  3: { name: "Spitter", hoverY: 0.55, scaleX: 1, scaleY: 1, scaleZ: 1, barY: 1.35 },
  4: { name: "Bulwark", hoverY: 0.72, scaleX: 1.35, scaleY: 1.35, scaleZ: 1.35, barY: 1.85 },
  5: { name: "Big Bully", hoverY: 1.25, scaleX: 1, scaleY: 0.95, scaleZ: 1, barY: 2.9 },
  6: { name: "Big Roller", hoverY: 1.3, scaleX: 1, scaleY: 1, scaleZ: 1, barY: 3 },
  7: { name: "The Long Night", hoverY: 1.9, scaleX: 1.15, scaleY: 1.45, scaleZ: 1.15, barY: 4.2 },
};

const DEFAULT_PROFILE: EnemyProfile = ENEMY_PROFILES[1] ?? {
  name: "Gloomling",
  hoverY: 0.46,
  scaleX: 1,
  scaleY: 0.8,
  scaleZ: 1,
  barY: 1.15,
};

export function enemyProfile(kind: number): EnemyProfile {
  return ENEMY_PROFILES[kind] ?? DEFAULT_PROFILE;
}

export function enemyKindIndex(kindCode: number): number | null {
  if (!Number.isInteger(kindCode) || kindCode < 1 || kindCode > 7) return null;
  return kindCode - 1;
}

export interface EntityPose {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

export function createEntityPose(): EntityPose {
  return { x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, rotX: 0, rotY: 0, rotZ: 0 };
}

/** Write an enemy instance transform without allocating (launched spin, stunned squash). */
export function writeEnemyPose(
  out: EntityPose,
  kind: number,
  x: number,
  z: number,
  facingX: number,
  facingZ: number,
  flags: number,
  timeMs: number,
): void {
  const profile = enemyProfile(kind);
  const seconds = timeMs / 1000;
  const launched = (flags & ENEMY_FLAG_BITS.launched) !== 0;
  const stunned = (flags & ENEMY_FLAG_BITS.stunned) !== 0;
  const bob = Math.sin(seconds * 2.4 + x * 0.37 + z * 0.23) * 0.055;
  out.x = x;
  out.z = z;
  out.rotY = Math.atan2(facingX, facingZ);
  let sx = profile.scaleX;
  let sy = profile.scaleY;
  let sz = profile.scaleZ;
  out.y = profile.hoverY + bob;
  out.rotX = 0;
  out.rotZ = 0;
  if (launched) {
    out.y += 0.55;
    out.rotX = seconds * 7;
    out.rotZ = seconds * 5;
    sx *= 1.05;
    sy *= 1.05;
    sz *= 1.05;
  } else if (stunned) {
    out.y = profile.hoverY * 0.72;
    sx *= 0.9;
    sy *= 0.82;
    sz *= 0.9;
  }
  out.sx = sx;
  out.sy = sy;
  out.sz = sz;
}

export function writeProjectilePose(
  out: EntityPose,
  kind: number,
  x: number,
  z: number,
  timeMs: number,
): void {
  const seconds = timeMs / 1000;
  const baseScale = kind === 2 ? 1.1 : kind === 3 ? 1.05 : 0.82;
  const pulse = 1 + Math.sin(seconds * 9 + x + z) * 0.08;
  out.x = x;
  out.y = 0.9 + Math.sin(seconds * 4 + x) * 0.06;
  out.z = z;
  out.sx = baseScale * pulse;
  out.sy = baseScale * pulse;
  out.sz = baseScale * pulse;
  out.rotX = 0;
  out.rotY = seconds * 2;
  out.rotZ = 0;
}

export function hpBarColor(ratio: number, flags: number): string {
  if ((flags & ENEMY_FLAG_BITS.invulnerable) !== 0) return "#9fb6d6";
  if ((flags & ENEMY_FLAG_BITS.stunned) !== 0) return "#b794f4";
  if (ratio > 0.5) return "#6fe08a";
  if (ratio > 0.25) return "#f6c453";
  return "#ff6b6b";
}

export function enemyColor(kind: number): string {
  return ENEMY_KIND_COLOR[kind] ?? "#6e8f5e";
}

export function projectileColor(kind: number): string {
  return PROJECTILE_COLOR[kind] ?? "#ffd27a";
}
