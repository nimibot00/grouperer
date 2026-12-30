/** Full-screen portrait blocker for rooms (C9 section 6). */
export function RotateOverlay(): React.JSX.Element {
  return (
    <main
      data-testid="rotate-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="rotate-title"
      aria-describedby="rotate-body"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-night-950 p-6 text-center text-parchment-50"
    >
      <div
        aria-hidden="true"
        className="relative h-20 w-11 rotate-90 rounded-xl border-2 border-lantern-300 bg-night-800 shadow-lg shadow-black/50"
      >
        <span className="absolute top-1.5 left-1/2 h-1 w-4 -translate-x-1/2 rounded-full bg-lantern-400/70" />
        <span className="absolute inset-x-2 top-4 bottom-2 rounded border border-night-600/70" />
      </div>
      <h1 id="rotate-title" className="font-display text-2xl font-bold text-lantern-300">
        Rotate your phone
      </h1>
      <p id="rotate-body" className="max-w-xs text-sm text-parchment-200">
        Grouperer rooms play in landscape. Turn your device sideways to join the fight — the room
        keeps running while you rotate.
      </p>
    </main>
  );
}
