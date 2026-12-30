import type { RoomSnapshot } from "@grouperer/protocol";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { InvitePage, LandingPage } from "./app/JoinFlow.js";
import { LobbyPage } from "./app/LobbyPage.js";
import { MapPage } from "./app/MapPage.js";
import { ResultsPage } from "./app/ResultsPage.js";
import { RewardPage } from "./app/RewardPage.js";
import { errorCopy } from "./lib/errors.js";
import { connectGameSocket } from "./net/client.js";
import { useNetState } from "./net/hooks.js";
import { appNetStore } from "./net/store.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.js";
import { ToastViewport } from "./ui/Toast.js";

const GameSurface = lazy(() => import("./game/GameSurface.js"));

function InviteRoute(): React.JSX.Element {
  const params = useParams();
  return <InvitePage code={params.code ?? ""} />;
}

function RoomGate({
  snapshot,
  store = appNetStore,
}: {
  readonly snapshot: RoomSnapshot;
  readonly store?: typeof appNetStore;
}): React.JSX.Element {
  if (snapshot.phase === "lobby") {
    return <LobbyPage snapshot={snapshot} store={store} />;
  }
  if (snapshot.phase === "map") {
    return <MapPage snapshot={snapshot} />;
  }
  if (snapshot.phase === "reward") {
    return <RewardPage snapshot={snapshot} />;
  }
  if (snapshot.phase === "results") {
    return <ResultsPage snapshot={snapshot} store={store} />;
  }
  if (snapshot.phase === "room") {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center" role="status">
            Loading room…
          </div>
        }
      >
        <GameSurface snapshot={snapshot} store={store} />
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
          <RoomGate snapshot={state.snapshot} store={store} />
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
            <Route path="/" element={<LandingPage />} />
            <Route path="/r/:code" element={<InviteRoute />} />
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
