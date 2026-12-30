/** Detect WebGL2 support before mounting the R3F canvas; fallback handles the rest. */
export function supportsWebGL2(): boolean {
  try {
    if (typeof document === "undefined") return false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2");
    return context !== null;
  } catch {
    return false;
  }
}
