import type { RoomSnapshot } from "@grouperer/protocol";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useParams } from "react-router-dom";
import { InvitePage, LandingPage } from "./app/JoinFlow.js";
import { LobbyPage } from "./app/LobbyPage.js";
import { MapPage } from "./app/MapPage.js";
import { noticePresentation } from "./app/notices.js";
import { ResultsPage } from "./app/ResultsPage.js";
import { RewardPage } from "./app/RewardPage.js";
import { synthAudio } from "./audio/synth.js";
import { errorCopy } from "./lib/errors.js";
import { connectGameSocket } from "./net/client.js";
import { useNetState } from "./net/hooks.js";
import { appNetStore } from "./net/store.js";
import { applySettingsToDocument } from "./settings/applySettings.js";
import { appSettings } from "./settings/settings.js";
import {
  ConnectionErrorScreen,
  ReconnectBanner,
  ReconnectSlowOverlay,
  SessionReplacedScreen,
} from "./ui/ConnectionOverlays.js";
import { ErrorBoundary } from "./ui/ErrorBoundary.js";
import { ToastViewport } from "./ui/Toast.js";
import { toastStore } from "./ui/toastStore.js";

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

  useEffect(() => {
    const apply = (): void => {
      const settings = appSettings.getState();
      applySettingsToDocument(settings);
      synthAudio.setMuted(settings.muted);
    };
    apply();
    return appSettings.subscribe(apply);
  }, []);

  const snapshotVersion = state.snapshotVersion;
  useEffect(() => {
    void snapshotVersion;
    const notice = store.consumeNotice();
    if (notice === null) return;
    const presentation = noticePresentation(notice);
    toastStore.add(presentation.message, presentation.tone);
    if (presentation.clearRoom) store.resetRoom();
  }, [snapshotVersion, store]);

  if (connection.status === "replaced") {
    return <SessionReplacedScreen />;
  }
  if (connection.status === "error") {
    return (
      <ConnectionErrorScreen
        code={connection.errorCode ?? "NETWORK_ERROR"}
        message={
          connection.errorCode === undefined ? "Could not connect to the server." : undefined
        }
      />
    );
  }

  const content =
    state.snapshot !== null ? (
      <ErrorBoundary>
        <RoomGate snapshot={state.snapshot} store={store} />
      </ErrorBoundary>
    ) : (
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
              className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950"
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
    );

  return (
    <>
      {content}
      <ReconnectBanner status={connection.status} />
      <ReconnectSlowOverlay status={connection.status} />
      <ToastViewport />
    </>
  );
}
