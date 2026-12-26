/** Round non-negative values half up to integers (C1/C4 damage/HP convention). */
export function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

export function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}
