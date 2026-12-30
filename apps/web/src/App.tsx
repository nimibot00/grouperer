import type { RoomSnapshot } from "@grouperer/protocol";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { errorCopy } from "./lib/errors.js";
import { connectGameSocket } from "./net/client.js";
import { useNetState } from "./net/hooks.js";
import { appNetStore } from "./net/store.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.js";
import { ToastViewport } from "./ui/Toast.js";

const GameSurface = lazy(() => import("./game/GameSurface.js"));

function LandingPlaceholder(): React.JSX.Element {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="font-display text-4xl font-bold tracking-tight text-lantern-300">Grouperer</h1>
      <p className="max-w-xl text-sm text-parchment-200">
        Follow the lantern map with up to 4 friends. Aim and blast the Gloom, shove trouble out of
        the way, and revive friends. Clear rooms, pick a shared boon, beat The Long Night.
      </p>
    </main>
  );
}

function InvitePlaceholder(): React.JSX.Element {
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-display text-3xl font-bold text-lantern-300">Join a room</h1>
      <p className="text-sm text-parchment-200">Invite flow arrives with F-043.</p>
    </main>
  );
}

function RoomGate({ snapshot }: { readonly snapshot: RoomSnapshot }): React.JSX.Element {
  if (snapshot.phase === "room") {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center" role="status">
            Loading room…
          </div>
        }
      >
        <GameSurface snapshot={snapshot} />
      </Suspense>
    );
  }
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="font-display text-3xl font-bold text-lantern-300">Grouperer</h1>
      <p className="text-sm text-parchment-200">
        Room {snapshot.room.code} · {snapshot.phase}
      </p>
    </main>
  );
}

export interface AppProps {
  readonly store?: typeof appNetStore;
}

export function App({ store = appNetStore }: AppProps): React.JSX.Element {
  const [bootState, setBootState] = useState<"loading" | "ready" | "error">("loading");
  const [bootError, setBootError] = useState<string | null>(null);
  const state = useNetState(store);
  const connection = state.connection;

  useEffect(() => {
    let cancelled = false;
    connectGameSocket(store).then(
      () => {
        if (!cancelled) setBootState("ready");
      },
      (error: unknown) => {
        if (cancelled) return;
        const code = (error as { code?: string } | null)?.code;
        setBootError(errorCopy(code ?? "INTERNAL_ERROR"));
        setBootState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store]);

  if (state.snapshot !== null) {
    return (
      <>
        <ErrorBoundary>
          <RoomGate snapshot={state.snapshot} />
        </ErrorBoundary>
        <ToastViewport />
      </>
    );
  }

  return (
    <>
      <ErrorBoundary>
        {bootState === "error" ? (
          <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
            <h1 className="font-display text-2xl font-bold text-danger-400">
              Cannot reach the inn
            </h1>
            <p className="max-w-md text-sm text-parchment-200" role="alert">
              {bootError}
            </p>
            <button
              type="button"
              className="rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          </main>
        ) : (
          <Routes>
            <Route path="/" element={<LandingPlaceholder />} />
            <Route path="/r/:code" element={<InvitePlaceholder />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </ErrorBoundary>
      {connection.status === "reconnecting" ? (
        <div
          role="status"
          className="fixed inset-x-0 bottom-3 mx-auto w-fit rounded-full border border-lantern-400/50 bg-night-800/90 px-4 py-1 text-xs"
        >
          Reconnecting…
        </div>
      ) : null}
      <ToastViewport />
    </>
  );
}
