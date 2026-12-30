import type { NetStore } from "../net/store.js";
import type { SynthAudio } from "./synth.js";

export interface GestureTarget {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
}

/** Wire store event batches to synth SFX and unlock audio on the first pointer/key gesture. */
export function attachAudio(
  store: NetStore,
  audio: SynthAudio,
  target: GestureTarget | null = typeof window === "undefined" ? null : window,
): () => void {
  const unlock = (): void => {
    audio.unlock();
  };
  target?.addEventListener("pointerdown", unlock, { passive: true });
  target?.addEventListener("keydown", unlock, { passive: true });
  const unsubscribe = store.subscribeEvents((batch) => {
    for (const tuple of batch.ev) {
      const code = tuple[0];
      if (typeof code === "string") audio.playEvent(code);
    }
  });
  return () => {
    unsubscribe();
    target?.removeEventListener("pointerdown", unlock, { passive: true });
    target?.removeEventListener("keydown", unlock, { passive: true });
  };
}
