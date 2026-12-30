import { useEffect, useSyncExternalStore } from "react";
import { type ToastItem, toastStore } from "./toastStore.js";

function ToastRow({ toast }: { readonly toast: ToastItem }): React.JSX.Element {
  useEffect(() => {
    const timer = window.setTimeout(() => toastStore.dismiss(toast.id), 4500);
    return () => window.clearTimeout(timer);
  }, [toast.id]);
  const toneClass =
    toast.tone === "error"
      ? "border-danger-400/70 bg-red-950/95 text-red-50"
      : toast.tone === "success"
        ? "border-teal-400/70 bg-emerald-950/95 text-emerald-50"
        : "border-lantern-400/60 bg-night-800/95 text-parchment-50";
  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex max-w-sm items-start gap-3 rounded-lg border px-4 py-3 text-sm shadow-xl shadow-black/50 ${toneClass}`}
    >
      <span className="min-w-0 flex-1 break-words">{toast.message}</span>
      <button
        type="button"
        aria-label="Dismiss notification"
        className="rounded px-2 py-0.5 text-xs opacity-80 hover:opacity-100"
        onClick={() => toastStore.dismiss(toast.id)}
      >
        ✕
      </button>
    </div>
  );
}

export function ToastViewport(): React.JSX.Element {
  const toasts = useSyncExternalStore(
    toastStore.subscribe,
    toastStore.getToasts,
    toastStore.getToasts,
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 p-3 safe-top">
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} />
      ))}
    </div>
  );
}
