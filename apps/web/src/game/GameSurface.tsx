import type { RoomSnapshot } from "@grouperer/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { attachAudio } from "../audio/attach.js";
import { synthAudio } from "../audio/synth.js";
import { RoomSession } from "../net/roomSession.js";
import { appNetStore, type NetStore } from "../net/store.js";
import { appSettings } from "../settings/settings.js";
import { usePortraitViewport } from "../touch/orientation.js";
import { RotateOverlay } from "../touch/RotateOverlay.js";
import { TouchControls } from "../touch/TouchControls.js";
import { AwayCue } from "../ui/AwayCue.js";
import { CombatPopups } from "../ui/CombatPopups.js";
import { ContextLossOverlay } from "../ui/ContextLossOverlay.js";
import { ControlHints } from "../ui/ControlHints.js";
import { RoomHud } from "../ui/RoomHud.js";
import { FxSystem } from "./fxSystem.js";
import { RoomCanvas } from "./RoomCanvas.js";
import { supportsWebGL2 } from "./webgl.js";

declare const __E2E_BUILD__: boolean;

export interface GameSurfaceProps {
  readonly snapshot: RoomSnapshot;
  readonly store?: NetStore;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Lazy-loaded room chunk: owns the per-room input/prediction session, FX state, audio bridge,
 * touch controls, rotation guard and R3F canvas. Three.js/R3F stay out of the initial bundle.
 */
export default function GameSurface({
  snapshot,
  store = appNetStore,
}: GameSurfaceProps): React.JSX.Element {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<RoomSession | null>(null);
  if (sessionRef.current === null) sessionRef.current = new RoomSession({ store });
  const session = sessionRef.current;
  const fxRef = useRef<FxSystem | null>(null);
  if (fxRef.current === null) {
    const settings = appSettings.getState();
    fxRef.current = new FxSystem({
      reducedMotion: settings.reducedMotion,
      showDamageNumbers: settings.showDamageNumbers && !settings.reducedMotion,
    });
  }
  const fx = fxRef.current;
  const portrait = usePortraitViewport();
  const [webglOk] = useState(() => supportsWebGL2());
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const handleContextLost = useCallback(() => setContextLost(true), []);
  const handleContextRestored = useCallback(() => setContextLost(false), []);
  const retryCanvas = useCallback(() => {
    setCanvasKey((key) => key + 1);
    setContextLost(false);
  }, []);

  useEffect(() => {
    const sync = (): void => {
      const settings = appSettings.getState();
      fx.setReducedMotion(settings.reducedMotion);
      fx.setShowDamageNumbers(settings.showDamageNumbers && !settings.reducedMotion);
      synthAudio.setMuted(settings.muted);
    };
    sync();
    const unsubscribeSettings = appSettings.subscribe(sync);
    const unsubscribeEvents = store.subscribeEvents((batch) => {
      fx.handleEvents(batch, nowMs());
    });
    const detachAudio = attachAudio(store, synthAudio);
    return () => {
      unsubscribeSettings();
      unsubscribeEvents();
      detachAudio();
    };
  }, [fx, store]);

  useEffect(() => {
    store.setOrientationBlocked(portrait);
    return () => {
      store.setOrientationBlocked(false);
    };
  }, [portrait, store]);

  useEffect(() => {
    return () => {
      session.dispose();
    };
  }, [session]);

  useEffect(() => {
    if (!__E2E_BUILD__) return;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void import("../e2e/e2eHook.js").then(({ attachE2eHook }) => {
      if (cancelled) return;
      cleanup = attachE2eHook(session);
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [session]);

  useEffect(() => {
    if (!webglOk || portrait) {
      session.stop();
      return;
    }
    session.start(surfaceRef.current ?? undefined);
    return () => {
      session.stop();
    };
  }, [session, webglOk, portrait]);

  if (portrait) {
    return <RotateOverlay />;
  }

  if (!webglOk) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-night-950 p-6 text-center text-parchment-50">
        <h1 className="font-display text-2xl font-bold text-lantern-300">WebGL2 is required</h1>
        <p className="max-w-md text-sm text-parchment-200" role="alert">
          Grouperer draws its rooms with WebGL2. Enable hardware acceleration or open the game in a
          recent desktop or mobile browser.
        </p>
      </main>
    );
  }

  return (
    <div
      ref={surfaceRef}
      role="application"
      aria-label="3D room view"
      data-testid="room-surface"
      className="relative h-dvh w-full touch-none overflow-hidden bg-night-950 select-none"
    >
      {snapshot.roomScene === undefined ? (
        <div className="flex h-full items-center justify-center" role="status">
          Preparing the room…
        </div>
      ) : (
        <>
          <RoomCanvas
            key={canvasKey}
            snapshot={snapshot}
            session={session}
            store={store}
            fx={fx}
            onContextLost={handleContextLost}
            onContextRestored={handleContextRestored}
          />
          {contextLost ? <ContextLossOverlay onRetry={retryCanvas} /> : null}
          <TouchControls controller={session.controller} />
          <RoomHud snapshot={snapshot} store={store} />
          <ControlHints />
          <AwayCue />
          <CombatPopups fx={fx} />
        </>
      )}
    </div>
  );
}
