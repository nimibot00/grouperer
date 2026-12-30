export function ContextLossOverlay({
  onRetry,
}: {
  readonly onRetry: () => void;
}): React.JSX.Element {
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Graphics interrupted"
      data-testid="context-loss-overlay"
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-night-950/90 p-6 text-center text-parchment-50"
    >
      <h2 className="font-display text-2xl font-bold text-lantern-300">Graphics interrupted</h2>
      <p className="max-w-sm text-sm text-parchment-200">
        The graphics context was lost. Your room is still running — reload the canvas to continue.
      </p>
      <button
        type="button"
        className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
        onClick={onRetry}
      >
        Reload canvas
      </button>
    </div>
  );
}
