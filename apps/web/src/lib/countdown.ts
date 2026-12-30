import { useEffect, useRef, useState } from "react";

export function clampRemaining(remainingMs: number): number {
  if (!Number.isFinite(remainingMs) || remainingMs < 0) return 0;
  return remainingMs;
}

export function formatCountdown(remainingMs: number): string {
  const seconds = Math.ceil(clampRemaining(remainingMs) / 1000);
  return `${String(seconds)}s`;
}

export function countdownPercent(remainingMs: number, totalMs: number): number {
  if (!Number.isFinite(totalMs) || totalMs <= 0) return 0;
  return Math.max(0, Math.min(100, (clampRemaining(remainingMs) / totalMs) * 100));
}

/**
 * Render a server deadline countdown using a client/server offset computed once per snapshot.
 * `resetKey` changes when a new snapshot or vote arrives so the offset is refreshed.
 */
export function useServerCountdown(
  deadlineMs: number,
  serverNow: number,
  resetKey: string,
  nowFn: () => number = Date.now,
): number {
  const offsetRef = useRef(0);
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    void resetKey;
    offsetRef.current = serverNow - nowFn();
    const update = (): void => {
      setRemaining(clampRemaining(deadlineMs - (nowFn() + offsetRef.current)));
    };
    update();
    const timer = window.setInterval(update, 200);
    return () => window.clearInterval(timer);
  }, [deadlineMs, serverNow, resetKey, nowFn]);

  return remaining;
}
