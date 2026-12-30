import { useEffect, useState } from "react";
import { appSettings, type SettingsStore, useSettings } from "../settings/settings.js";

export const CONTROL_HINT_DURATION_MS = 15_000;

/** Small desktop control legend shown for the first 15 s of the first room (C9 section 2). */
export function ControlHints({
  durationMs = CONTROL_HINT_DURATION_MS,
  store = appSettings,
}: {
  readonly durationMs?: number;
  readonly store?: SettingsStore;
}): React.JSX.Element | null {
  const settings = useSettings(store);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setExpired(true), durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs]);
  if (expired || !settings.showControlHints) return null;
  return (
    <div
      data-testid="control-hints"
      aria-hidden="true"
      className="pointer-events-none absolute bottom-3 left-3 z-[6] hidden rounded-lg border border-night-700 bg-night-900/80 px-3 py-2 text-[11px] text-parchment-200 md:block"
    >
      WASD move · Mouse aim + fire · Space dash · Hold E revive
    </div>
  );
}
