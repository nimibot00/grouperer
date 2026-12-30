import { type ReactNode, useEffect, useId, useRef } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export interface DialogProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
  readonly initialFocusRef?: React.RefObject<HTMLElement | null>;
  readonly role?: "dialog" | "alertdialog";
}

/**
 * Accessible modal dialog with focus trap, initial focus, Escape-to-close and focus restore.
 */
export function Dialog({
  title,
  children,
  onClose,
  initialFocusRef,
  role = "dialog",
}: DialogProps): React.JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    if (panel === null) return;
    const focusables = (): HTMLElement[] =>
      [...panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
        (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
      );

    const preferred = initialFocusRef?.current ?? focusables()[0] ?? panel;
    preferred.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) return;
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === panel || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previous?.isConnected) previous.focus();
    };
  }, [initialFocusRef, onClose]);

  const panelClass =
    "max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-night-700 bg-night-900 p-5 text-parchment-50 shadow-2xl shadow-black/60";
  const content = (
    <>
      <h2 id={titleId} className="font-display text-xl font-bold text-lantern-300">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </>
  );
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      {role === "alertdialog" ? (
        <div
          ref={panelRef}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={panelClass}
        >
          {content}
        </div>
      ) : (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className={panelClass}
        >
          {content}
        </div>
      )}
    </div>
  );
}
