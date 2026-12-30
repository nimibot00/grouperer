import { useEffect, useState } from "react";

/** C9 section 6: rooms are landscape-only; portrait means `innerHeight > innerWidth`. */
export function isPortraitViewport(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false;
  }
  return height > width;
}

export function readPortraitViewport(): boolean {
  if (typeof window === "undefined") return false;
  return isPortraitViewport(window.innerWidth, window.innerHeight);
}

export function usePortraitViewport(): boolean {
  const [portrait, setPortrait] = useState(readPortraitViewport);
  useEffect(() => {
    const update = (): void => setPortrait(readPortraitViewport());
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return portrait;
}
