import { useEffect, useState } from "react";
import { errorCopy } from "../lib/errors.js";
import type { ConnectionStatus } from "../net/store.js";

export const SLOW_RECONNECT_MS = 2000;

export function useSlowReconnect(status: ConnectionStatus, delayMs = SLOW_RECONNECT_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status !== "reconnecting") {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [status, delayMs]);
  return status === "reconnecting" && slow;
}

export function ReconnectBanner({
  status,
}: {
  readonly status: ConnectionStatus;
}): React.JSX.Element | null {
  if (status !== "reconnecting") return null;
  return (
    <div
      role="status"
      data-testid="reconnect-banner"
      className="pointer-events-none fixed inset-x-0 top-2 z-[60] mx-auto w-fit rounded-full border border-lantern-400/50 bg-night-800/90 px-4 py-1 text-xs text-parchment-50 safe-top"
    >
      Reconnecting…
    </div>
  );
}

export function ReconnectSlowOverlay({
  status,
  delayMs = SLOW_RECONNECT_MS,
}: {
  readonly status: ConnectionStatus;
  readonly delayMs?: number;
}): React.JSX.Element | null {
  const slow = useSlowReconnect(status, delayMs);
  if (!slow) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Reconnecting"
      data-testid="reconnect-overlay"
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-night-950/80 p-6 text-center text-parchment-50 backdrop-blur-sm"
    >
      <span
        aria-hidden="true"
        className="h-10 w-10 animate-spin rounded-full border-4 border-night-700 border-t-lantern-300"
      />
      <h2 className="font-display text-2xl font-bold text-lantern-300">Still reconnecting…</h2>
      <p className="max-w-sm text-sm text-parchment-200">
        Your room keeps running on the server. We&apos;ll restore your HUD as soon as the connection
        returns.
      </p>
    </div>
  );
}

export function SessionReplacedScreen(): React.JSX.Element {
  return (
    <main
      data-testid="session-replaced"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-night-950 p-6 text-center text-parchment-50"
    >
      <h1 className="font-display text-3xl font-bold text-danger-400">
        Session opened in another tab
      </h1>
      <p className="max-w-md text-sm text-parchment-200" role="alert">
        This session was opened in another tab. Only one tab can control a Grouperer at a time.
      </p>
      <button
        type="button"
        className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
        onClick={() => window.location.reload()}
      >
        Reload here
      </button>
    </main>
  );
}

export function ConnectionErrorScreen({
  code,
  message,
}: {
  readonly code?: string | undefined;
  readonly message?: string | undefined;
}): React.JSX.Element {
  const copy = errorCopy(code ?? "INTERNAL_ERROR", message);
  return (
    <main
      data-testid="connection-error"
      className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-night-950 p-6 text-center text-parchment-50"
    >
      <h1 className="font-display text-2xl font-bold text-danger-400">Connection lost</h1>
      <p className="max-w-md text-sm text-parchment-200" role="alert">
        {copy}
      </p>
      <button
        type="button"
        className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
        onClick={() => window.location.reload()}
      >
        Reload Grouperer
      </button>
    </main>
  );
}
