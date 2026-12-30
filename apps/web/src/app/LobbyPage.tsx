import type { RoomSnapshot } from "@grouperer/protocol";
import { useEffect, useState } from "react";
import { errorCopy } from "../lib/errors.js";
import { emitCommand } from "../net/client.js";
import { useNetState } from "../net/hooks.js";
import { appNetStore, type NetStore } from "../net/store.js";
import { ConfirmDialog, HelpOverlay } from "../ui/HelpOverlay.js";
import { COLOR_TEXT_CLASS, SymbolMark } from "../ui/SymbolMark.js";
import { toastStore } from "../ui/toastStore.js";
import type { CommandSender } from "./types.js";

const CONTROLS = [
  ["Move", "WASD / arrows"],
  ["Aim", "Mouse"],
  ["Fire", "Left mouse"],
  ["Dash", "Space"],
  ["Revive", "Hold E"],
] as const;

export interface LobbyPageProps {
  readonly snapshot: RoomSnapshot;
  readonly send?: CommandSender;
  readonly store?: NetStore;
  readonly onCopyInvite?: (url: string) => Promise<void>;
}

export function LobbyPage({
  snapshot,
  send = emitCommand,
  store = appNetStore,
  onCopyInvite,
}: LobbyPageProps): React.JSX.Element {
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const netState = useNetState(store);

  useEffect(() => {
    if (netState.connection.status === "reconnecting") {
      setHelpOpen(false);
      setConfirmAbandon(false);
    }
  }, [netState.connection.status]);

  const youId = snapshot.you.playerId;
  const isHost = snapshot.room.hostId === youId;
  const connectedCount = snapshot.players.filter((player) => player.connected).length;
  const inviteUrl = `${window.location.origin}/r/${snapshot.room.code}`;
  const emptySlots = Math.max(0, snapshot.room.maxPlayers - snapshot.players.length);

  useEffect(() => {
    if (helpOpen || confirmAbandon) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" || event.key === "?") {
        event.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [helpOpen, confirmAbandon]);

  const reportError = (code: string, message: string): void => {
    const copy = errorCopy(code, message);
    if (copy.length > 0) toastStore.add(copy, "error");
  };

  const run = async (key: string, command: string, payload: unknown = {}): Promise<boolean> => {
    setBusy(key);
    const result = await send(command, payload);
    setBusy(null);
    if (!result.ok) {
      reportError(result.error.code, result.error.message);
      return false;
    }
    return true;
  };

  const copyInvite = async (): Promise<void> => {
    try {
      if (onCopyInvite) await onCopyInvite(inviteUrl);
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(inviteUrl);
      else throw new Error("clipboard unavailable");
      toastStore.add("Invite link copied.", "success");
    } catch {
      toastStore.add("Could not copy the invite link.", "error");
    }
  };

  const handleLeave = async (): Promise<void> => {
    const ok = await run("leave", "room:leave", {});
    if (ok) store.resetRoom();
  };

  const handleStart = async (): Promise<void> => {
    await run("start", "game:start", {});
  };

  const handleAbandon = async (): Promise<void> => {
    setConfirmAbandon(false);
    await run("abandon", "run:abandon", {});
  };

  return (
    <main
      data-testid="screen-lobby"
      className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 px-4 py-6 sm:px-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.25em] text-lantern-400 uppercase">
            Lobby
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-lantern-300">
            Room <span className="font-mono tracking-[0.2em]">{snapshot.room.code}</span>
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              onClick={() => void copyInvite()}
              className="min-h-11 rounded-lg border border-lantern-400/60 bg-night-800 px-3 py-2 font-medium text-lantern-200 hover:bg-night-700"
            >
              Copy invite link
            </button>
            <span className="text-xs text-slate-400">{inviteUrl}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Open help"
            className="min-h-11 min-w-11 rounded-lg border border-night-700 bg-night-800 px-3 text-lg font-bold text-lantern-200 hover:bg-night-700"
            onClick={() => setHelpOpen(true)}
          >
            ?
          </button>
          <button
            type="button"
            disabled={busy !== null}
            className="min-h-11 rounded-lg border border-danger-400/70 px-4 py-2 font-semibold text-danger-400 hover:bg-red-950/40 disabled:opacity-60"
            onClick={() => void handleLeave()}
          >
            Leave
          </button>
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-[1.4fr_1fr]">
        <section
          aria-labelledby="party-heading"
          className="rounded-2xl border border-night-700 bg-night-900/80 p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="party-heading" className="font-display text-xl font-semibold">
              Party
            </h2>
            <span className="text-xs text-slate-400">
              {connectedCount}/{snapshot.room.maxPlayers} connected
            </span>
          </div>
          <ul className="mt-4 grid gap-2">
            {snapshot.players.map((player) => {
              const isYou = player.id === youId;
              return (
                <li
                  key={player.id}
                  className={`flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                    isYou
                      ? "border-lantern-400/60 bg-night-800"
                      : "border-night-700 bg-night-800/50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <SymbolMark
                      symbol={player.symbol}
                      color={player.color}
                      size="md"
                      label={`${player.color} ${player.symbol}`}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        <span className={COLOR_TEXT_CLASS[player.color]}>{player.name}</span>
                        {isYou ? <span className="ml-2 text-xs text-slate-400">(you)</span> : null}
                      </p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        {player.isHost ? (
                          <span className="rounded bg-lantern-400/20 px-1.5 py-0.5 font-semibold text-lantern-200">
                            Host
                          </span>
                        ) : null}
                        <span
                          className={
                            player.connected ? "text-teal-300" : "text-slate-400 line-through"
                          }
                        >
                          {player.connected ? "Connected" : "Offline"}
                        </span>
                      </p>
                    </div>
                  </div>
                  {isHost && !player.isHost ? (
                    <button
                      type="button"
                      disabled={busy !== null}
                      aria-label={`Kick ${player.name}`}
                      className="min-h-11 rounded-lg border border-night-700 px-3 py-1 text-sm text-parchment-200 hover:border-danger-400/70 hover:text-danger-400 disabled:opacity-60"
                      onClick={() =>
                        void run(`kick:${player.id}`, "lobby:kick", { playerId: player.id })
                      }
                    >
                      Kick
                    </button>
                  ) : null}
                </li>
              );
            })}
            {Array.from({ length: emptySlots }, (_, index) => (
              <li
                key={`empty-${String(index)}`}
                className="flex min-h-14 items-center rounded-xl border border-dashed border-night-700 px-3 text-sm text-slate-400"
              >
                Waiting for a Grouperer…
              </li>
            ))}
          </ul>

          <div className="mt-5 flex flex-col gap-2 border-t border-night-700 pt-4">
            {isHost ? (
              <button
                type="button"
                disabled={busy !== null || connectedCount < 1 || connectedCount > 4}
                onClick={() => void handleStart()}
                className="min-h-11 rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy === "start" ? "Starting…" : "Start run"}
              </button>
            ) : (
              <p
                className="rounded-lg bg-night-800/60 px-3 py-2 text-sm text-parchment-200"
                role="status"
              >
                Waiting for host to start the run…
              </p>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <section
            aria-labelledby="controls-heading"
            className="rounded-2xl border border-night-700 bg-night-900/80 p-5"
          >
            <h2 id="controls-heading" className="font-display text-xl font-semibold">
              Controls
            </h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {CONTROLS.map(([action, keys]) => (
                <div key={action} className="contents">
                  <dt className="font-medium text-lantern-200">{action}</dt>
                  <dd className="text-parchment-200">{keys}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-slate-400">
              Touch: left stick moves, right stick aims and fires, side buttons dash and interact.
            </p>
          </section>

          <section className="rounded-2xl border border-night-700 bg-night-900/60 p-5 text-sm text-parchment-200">
            <h2 className="font-display text-lg font-semibold text-lantern-200">Ready?</h2>
            <p className="mt-2">
              Follow the lantern map with up to 4 friends. Clear rooms together, share every boon,
              and keep the Hearth burning.
            </p>
          </section>
        </aside>
      </div>

      {helpOpen && !confirmAbandon ? (
        <HelpOverlay
          isHost={isHost}
          onClose={() => setHelpOpen(false)}
          onRequestAbandon={() => setConfirmAbandon(true)}
        />
      ) : null}
      {confirmAbandon ? (
        <ConfirmDialog
          title="Abandon this run?"
          body="Everyone connected returns to the lobby. No results or awards are saved."
          confirmLabel="Abandon run"
          cancelLabel="Keep playing"
          danger
          onConfirm={() => void handleAbandon()}
          onCancel={() => {
            setConfirmAbandon(false);
            setHelpOpen(false);
          }}
        />
      ) : null}
    </main>
  );
}
