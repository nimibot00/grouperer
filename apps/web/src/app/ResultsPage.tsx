import type { PlayerStats, ResultsView, RoomSnapshot, TeamStats } from "@grouperer/protocol";
import { useState } from "react";
import { boonMeta } from "../content/boonMeta.js";
import { errorCopy } from "../lib/errors.js";
import { formatDuration } from "../lib/format.js";
import { emitCommand } from "../net/client.js";
import { appNetStore, type NetStore } from "../net/store.js";
import { BoonStrip } from "../ui/BoonStrip.js";
import { COLOR_TEXT_CLASS, SymbolMark } from "../ui/SymbolMark.js";
import { toastStore } from "../ui/toastStore.js";
import type { CommandSender } from "./types.js";

const DEFEAT_COPY: Readonly<Record<ResultsView["reason"], string>> = {
  boss_defeated: "Dawn breaks. The Long Night blinks first.",
  wipe: "The Gloom got the whole group.",
  hearth_destroyed: "The Hearth went out.",
  time_cap: "The night would not end.",
};

const TEAM_STATS: readonly (readonly [keyof TeamStats, string])[] = [
  ["kills", "Kills"],
  ["revives", "Revives"],
  ["downs", "Downs"],
  ["shoveLaunches", "Shove launches"],
  ["pinballHits", "Pinball hits"],
  ["friendlyBumps", "Friendly bumps"],
  ["wallBonks", "Wall bonks"],
  ["hearthDamageTaken", "Hearth damage"],
];

const PLAYER_STATS: readonly (readonly [keyof PlayerStats, string])[] = [
  ["kills", "Kills"],
  ["damageDealt", "Damage"],
  ["revives", "Revives"],
  ["downs", "Downs"],
  ["pinballHits", "Pinball"],
  ["friendlyBumps", "Bumps"],
  ["wallBonks", "Wall bonks"],
  ["stationaryDamageBlocked", "Blocked"],
];

export function resultsBannerCopy(results: ResultsView): string {
  if (results.outcome === "victory") return DEFEAT_COPY.boss_defeated;
  return DEFEAT_COPY[results.reason];
}

export interface ResultsPageProps {
  readonly snapshot: RoomSnapshot;
  readonly send?: CommandSender;
  readonly store?: NetStore;
}

export function ResultsPage({
  snapshot,
  send = emitCommand,
  store = appNetStore,
}: ResultsPageProps): React.JSX.Element {
  const results = snapshot.results;
  const [busy, setBusy] = useState<string | null>(null);
  const isHost = snapshot.room.hostId === snapshot.you.playerId;

  if (results === undefined) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <p className="text-sm text-parchment-200">Waiting for results…</p>
      </main>
    );
  }

  const reportError = (code: string, message: string): void => {
    const copy = errorCopy(code, message);
    if (copy.length > 0) toastStore.add(copy, "error");
  };

  const run = async (key: string, command: string): Promise<boolean> => {
    setBusy(key);
    const result = await send(command, {});
    setBusy(null);
    if (!result.ok) {
      reportError(result.error.code, result.error.message);
      return false;
    }
    return true;
  };

  const handleLeave = async (): Promise<void> => {
    const ok = await run("leave", "room:leave");
    if (ok) store.resetRoom();
  };

  const victory = results.outcome === "victory";

  return (
    <main
      data-testid="screen-results"
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 px-3 py-6 sm:px-6"
    >
      <header
        className={`rounded-2xl border p-5 text-center ${
          victory ? "border-lantern-400/70 bg-lantern-400/10" : "border-danger-400/60 bg-red-950/30"
        }`}
      >
        <p className="text-xs font-semibold tracking-[0.3em] text-slate-300 uppercase">
          {victory ? "Victory" : "Defeat"}
        </p>
        <h1
          className={`mt-1 font-display text-4xl font-bold ${
            victory ? "text-lantern-300" : "text-danger-400"
          }`}
        >
          {victory ? "Victory" : "Defeat"}
        </h1>
        <p className="mt-2 text-base text-parchment-100">{resultsBannerCopy(results)}</p>
        <dl className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-slate-400">Seed</dt>
            <dd className="font-mono text-parchment-100">GRP-{results.seed}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Time</dt>
            <dd className="font-mono text-parchment-100">{formatDuration(results.durationMs)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Rooms cleared</dt>
            <dd className="font-mono text-parchment-100">{results.roomsCleared}</dd>
          </div>
        </dl>
      </header>

      <section
        aria-labelledby="boons-heading"
        className="rounded-2xl border border-night-700 bg-night-900/75 p-4"
      >
        <h2 id="boons-heading" className="font-display text-lg font-semibold">
          Shared boons
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <BoonStrip boons={results.boons} label="Shared boons" />
        </div>
        {results.boons.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-2 text-xs text-slate-300">
            {results.boons.map((boon) => (
              <li key={boon.id}>
                {boonMeta(boon.id).name} · Tier {boon.tier}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section
        aria-labelledby="team-stats-heading"
        className="rounded-2xl border border-night-700 bg-night-900/75 p-4"
      >
        <h2 id="team-stats-heading" className="font-display text-lg font-semibold">
          Team stats
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {TEAM_STATS.map(([key, label]) => (
            <div key={key} className="rounded-lg border border-night-700/70 bg-night-800/60 p-2">
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="font-mono text-base text-parchment-50">{results.team[key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="players-heading" className="flex flex-col gap-3">
        <h2 id="players-heading" className="font-display text-lg font-semibold">
          Grouperers
        </h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {results.players.map((player) => (
            <li
              key={player.playerId}
              className="rounded-2xl border border-night-700 bg-night-900/80 p-4"
            >
              <div className="flex items-center gap-2">
                <SymbolMark symbol={player.symbol} color={player.color} size="md" />
                <h3 className={`font-display text-xl font-bold ${COLOR_TEXT_CLASS[player.color]}`}>
                  {player.name}
                </h3>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
                {PLAYER_STATS.map(([key, label]) => (
                  <div key={key} className="rounded bg-night-800/70 px-2 py-1">
                    <dt className="text-slate-400">{label}</dt>
                    <dd className="font-mono text-sm text-parchment-100">{player.stats[key]}</dd>
                  </div>
                ))}
              </dl>
              {player.awards.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-1.5">
                  {player.awards.map((award) => (
                    <li
                      key={award.id}
                      className="rounded-lg border border-lantern-400/40 bg-lantern-400/10 px-2 py-1.5"
                    >
                      <p className="text-sm font-semibold text-lantern-200">{award.title}</p>
                      <p className="text-xs text-parchment-200">{award.quip}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <footer className="flex flex-wrap items-center justify-center gap-3 border-t border-night-700 pt-4">
        {isHost ? (
          <>
            <button
              type="button"
              disabled={busy !== null}
              className="min-h-11 rounded-lg bg-lantern-400 px-5 py-2 font-semibold text-night-950 hover:bg-lantern-300 disabled:opacity-60"
              onClick={() => void run("rematch", "game:rematch")}
            >
              {busy === "rematch" ? "Starting…" : "Play again"}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              className="min-h-11 rounded-lg border border-night-700 px-5 py-2 font-semibold text-parchment-100 hover:bg-night-800 disabled:opacity-60"
              onClick={() => void run("lobby", "game:toLobby")}
            >
              Back to lobby
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-parchment-200" role="status">
              Waiting for the host to choose Play again or Back to lobby…
            </p>
            <button
              type="button"
              disabled={busy !== null}
              className="min-h-11 rounded-lg border border-danger-400/70 px-5 py-2 font-semibold text-danger-400 hover:bg-red-950/40 disabled:opacity-60"
              onClick={() => void handleLeave()}
            >
              Leave
            </button>
          </>
        )}
      </footer>
    </main>
  );
}
