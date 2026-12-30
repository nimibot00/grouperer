import { useEffect, useRef, useState } from "react";

export const AWAY_CUE_THRESHOLD_MS = 5000;
export const AWAY_CUE_VISIBLE_MS = 1500;

export function shouldShowAwayCue(hiddenDurationMs: number): boolean {
  return Number.isFinite(hiddenDurationMs) && hiddenDurationMs > AWAY_CUE_THRESHOLD_MS;
}

/** Shows "Welcome back — you were away" for 1.5 s after returning from >5 s hidden (C9 §5). */
export function AwayCue(): React.JSX.Element | null {
  const [visible, setVisible] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        setVisible(false);
        return;
      }
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (hiddenAt !== null && shouldShowAwayCue(Date.now() - hiddenAt)) {
        setVisible(true);
        if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(() => {
          setVisible(false);
          hideTimerRef.current = null;
        }, AWAY_CUE_VISIBLE_MS);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  if (!visible) return null;
  return (
    <div
      role="status"
      data-testid="away-cue"
      className="pointer-events-none absolute inset-x-0 top-20 z-20 mx-auto w-fit rounded-full border border-teal-400/60 bg-night-900/90 px-4 py-1.5 text-sm text-teal-200"
    >
      Welcome back — you were away
    </div>
  );
}
