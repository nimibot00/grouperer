import { useRef } from "react";
import { BOON_LIST, RARITY_LABEL } from "../content/boonMeta.js";
import { Dialog } from "./Dialog.js";
import { SettingsSection } from "./SettingsSection.js";

export interface HelpOverlayProps {
  readonly isHost: boolean;
  readonly onClose: () => void;
  readonly onRequestAbandon: () => void;
}

export function HelpOverlay({
  isHost,
  onClose,
  onRequestAbandon,
}: HelpOverlayProps): React.JSX.Element {
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog title="How to play" onClose={onClose} initialFocusRef={closeRef}>
      <div className="space-y-5 text-sm text-parchment-200">
        <section aria-labelledby="help-controls">
          <h3 id="help-controls" className="font-semibold text-parchment-50">
            Controls
          </h3>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-medium text-lantern-200">Move</dt>
            <dd>WASD / arrows (left touch stick)</dd>
            <dt className="font-medium text-lantern-200">Aim &amp; Fire</dt>
            <dd>Mouse + left button (right touch stick)</dd>
            <dt className="font-medium text-lantern-200">Dash</dt>
            <dd>Space (Dash button)</dd>
            <dt className="font-medium text-lantern-200">Revive / Interact</dt>
            <dd>Hold E (Interact button)</dd>
          </dl>
        </section>

        <section aria-labelledby="help-objective">
          <h3 id="help-objective" className="font-semibold text-parchment-50">
            Objective reminder
          </h3>
          <p className="mt-2">
            Follow the lantern map with up to 4 friends. Clear each room as a team, keep downed
            allies alive by holding Interact beside them, pick a shared boon after every room, and
            defeat The Long Night on the top layer.
          </p>
        </section>

        <section aria-labelledby="help-boons">
          <h3 id="help-boons" className="font-semibold text-parchment-50">
            Shared boons
          </h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {BOON_LIST.map((boon) => (
              <li key={boon.id} className="rounded-lg border border-night-700 bg-night-800/60 p-2">
                <p className="font-medium text-parchment-50">
                  {boon.name}{" "}
                  <span className="text-xs text-slate-400">{RARITY_LABEL[boon.rarity]}</span>
                </p>
                <p className="text-xs text-slate-300">{boon.flavor}</p>
              </li>
            ))}
          </ul>
        </section>

        <SettingsSection />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-night-700 pt-4">
          {isHost ? (
            <button
              type="button"
              className="min-h-11 rounded-lg border border-danger-400/70 px-4 py-2 font-semibold text-danger-400 hover:bg-red-950/50"
              onClick={onRequestAbandon}
            >
              Abandon run
            </button>
          ) : (
            <span />
          )}
          <button
            ref={closeRef}
            type="button"
            className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export interface ConfirmDialogProps {
  readonly title: string;
  readonly body: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly danger?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** Confirm dialog with the safe choice focused by default (C9 section 4). */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): React.JSX.Element {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog title={title} onClose={onCancel} initialFocusRef={cancelRef} role="alertdialog">
      <p className="text-sm text-parchment-200">{body}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button
          ref={cancelRef}
          type="button"
          className="min-h-11 rounded-lg border border-night-700 px-4 py-2 font-semibold text-parchment-50 hover:bg-night-800"
          onClick={onCancel}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={
            danger
              ? "min-h-11 rounded-lg bg-danger-400 px-4 py-2 font-semibold text-night-950 hover:bg-red-300"
              : "min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950"
          }
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
