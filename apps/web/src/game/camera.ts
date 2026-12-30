export interface CameraRig {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
  readonly near: number;
  readonly far: number;
}

export const CAMERA_FOV_DEG = 42;
export const CAMERA_ELEVATION_DEG = 58;

/**
 * Fixed camera framing a room rectangle for the current aspect ratio (C9).
 * Wide rooms push the camera back; portrait/short viewports pull it back further.
 */
export function computeCameraRig(halfW: number, halfD: number, aspect: number): CameraRig {
  const safeHalfW = Math.max(1, Number.isFinite(halfW) ? halfW : 1);
  const safeHalfD = Math.max(1, Number.isFinite(halfD) ? halfD : 1);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const vfov = (CAMERA_FOV_DEG * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * safeAspect);
  const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
  const margin = 1.6;
  const widthNeed = (safeHalfW + margin) / Math.tan(hfov / 2);
  const depthNeed = (safeHalfD + margin) / Math.max(0.35, Math.sin(elevation) * Math.tan(vfov / 2));
  const distance = Math.max(widthNeed, depthNeed) * 1.12 + 2.5;
  const y = Math.sin(elevation) * distance;
  const z = Math.cos(elevation) * distance;
  return {
    position: [0, y, z],
    target: [0, 0, 0],
    fov: CAMERA_FOV_DEG,
    near: 0.1,
    far: distance * 3 + 80,
  };
}
