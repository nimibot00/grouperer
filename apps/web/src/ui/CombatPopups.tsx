import { useEffect, useState } from "react";
import type { FxSystem } from "../game/fxSystem.js";

/** Throttled DOM text pop layer for BONK/LAUNCH/damage feedback (no per-frame React state). */
export function CombatPopups({ fx }: { readonly fx: FxSystem }): React.JSX.Element | null {
  const [texts, setTexts] = useState<readonly string[]>([]);
  useEffect(() => {
    const update = (): void => {
      const next = fx.activePopupTexts().slice(-6);
      setTexts((previous) => {
        if (
          previous.length === next.length &&
          previous.every((text, index) => text === next[index])
        ) {
          return previous;
        }
        return next;
      });
    };
    const timer = window.setInterval(update, 100);
    return () => window.clearInterval(timer);
  }, [fx]);
  if (texts.length === 0) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-24 flex flex-col items-center gap-0.5 text-sm font-bold text-lantern-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
    >
      {texts.map((text, index) => (
        <span key={`${String(index)}-${text}`}>{text}</span>
      ))}
    </div>
  );
}
