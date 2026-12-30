import type { RoomSnapshot, VoteOption } from "@grouperer/protocol";
import { useEffect, useState } from "react";
import { boonMeta, RARITY_CLASS, RARITY_LABEL } from "../content/boonMeta.js";
import { countdownPercent, formatCountdown, useServerCountdown } from "../lib/countdown.js";
import { errorCopy } from "../lib/errors.js";
import { roomClearNote } from "../lib/format.js";
import { emitCommand } from "../net/client.js";
import { COLOR_HEX } from "../ui/SymbolMark.js";
import { TeamMiniHp } from "../ui/TeamMiniHp.js";
import { toastStore } from "../ui/toastStore.js";
import type { CommandSender } from "./types.js";

const REWARD_VOTE_TOTAL_MS = 20_000;

function tierTransition(option: VoteOption): string {
  const before = option.tierBefore ?? 0;
  const after = option.tierAfter ?? Math.min(3, before + 1);
  return before <= 0 ? `New boon · Tier ${after}` : `Tier ${before} → ${after}`;
}

export interface RewardPageProps {
  readonly snapshot: RoomSnapshot;
  readonly send?: CommandSender;
  readonly now?: () => number;
}

export function RewardPage({
  snapshot,
  send = emitCommand,
  now = Date.now,
}: RewardPageProps): React.JSX.Element {
  const vote = snapshot.vote?.kind === "reward" ? snapshot.vote : undefined;
  const youId = snapshot.you.playerId;
  const [pendingVote, setPendingVote] = useState<{ voteId: string; option: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const deadlineMs = vote?.deadlineMs ?? snapshot.serverNow;
  const resetKey = vote
    ? `${String(snapshot.v)}:${vote.id}:${String(vote.deadlineMs)}`
    : `${String(snapshot.v)}:no-reward-vote`;
  const remainingMs = useServerCountdown(deadlineMs, snapshot.serverNow, resetKey, now);

  const effectiveYourVote =
    pendingVote !== null && vote !== undefined && pendingVote.voteId === vote.id
      ? pendingVote.option
      : (vote?.yourVote ?? null);
  const votesByPlayer: Record<string, string> = vote ? { ...vote.votes } : {};
  if (vote !== undefined && effectiveYourVote !== null) votesByPlayer[youId] = effectiveYourVote;
  const votedCount = Object.keys(votesByPlayer).length;
  const resolved =
    vote !== undefined && vote.connectedCount > 0 && votedCount >= vote.connectedCount;

  useEffect(() => {
    if (vote === undefined) return;
    setAnnouncement(
      `Reward vote open: choose ${vote.options.map((option) => option.label).join(" or ")}.`,
    );
  }, [vote]);

  useEffect(() => {
    if (vote === undefined || effectiveYourVote === null) return;
    const option = vote.options.find((item) => item.id === effectiveYourVote);
    if (option) setAnnouncement(`You voted for ${option.label}.`);
  }, [effectiveYourVote, vote]);

  useEffect(() => {
    if (resolved) setAnnouncement("Reward vote resolved.");
  }, [resolved]);

  const selectOption = async (option: VoteOption): Promise<void> => {
    if (vote === undefined || resolved) return;
    if (effectiveYourVote === option.id) return;
    setPendingVote({ voteId: vote.id, option: option.id });
    const result = await send("vote:cast", { voteId: vote.id, option: option.id });
    if (!result.ok) {
      if (result.error.code === "VOTE_CLOSED") return;
      setPendingVote(null);
      const copy = errorCopy(result.error.code, result.error.message);
      if (copy.length > 0) toastStore.add(copy, "error");
    }
  };

  const pipsFor = (optionId: string) =>
    snapshot.players.filter((player) => votesByPlayer[player.id] === optionId);
  const totalMs = REWARD_VOTE_TOTAL_MS;
  const percent = countdownPercent(remainingMs, totalMs);

  return (
    <main
      data-testid="screen-reward"
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 px-3 py-5 sm:px-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.25em] text-teal-300 uppercase">
            Room cleared
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-lantern-300">
            Pick a shared boon
          </h1>
          <p className="mt-2 max-w-xl text-sm text-parchment-200">
            {roomClearNote(snapshot.run?.boons ?? [])}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Seed{" "}
            <span className="font-mono tracking-wider text-parchment-200">
              GRP-{snapshot.run?.seed ?? "------"}
            </span>
          </p>
        </div>
        <TeamMiniHp snapshot={snapshot} />
      </header>

      {vote === undefined ? (
        <section className="rounded-2xl border border-night-700 bg-night-900/70 p-6 text-center">
          <p className="text-sm text-parchment-200">Waiting for the next reward…</p>
        </section>
      ) : (
        <>
          <section
            aria-label="Reward vote status"
            className="flex flex-col gap-2 rounded-2xl border border-night-700 bg-night-900/80 p-4"
          >
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-semibold text-parchment-50">
                {resolved ? "Resolved" : "Voting"}
              </span>
              <span className="font-mono text-lantern-200">
                <span className="sr-only">Vote countdown: </span>
                {resolved ? "Resolved" : formatCountdown(remainingMs)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-night-700">
              <div
                className="h-full bg-lantern-400 transition-[width] duration-200"
                style={{ width: `${String(percent)}%` }}
              />
            </div>
            <p className="text-xs text-slate-400">
              {resolved
                ? "Locking in the group's choice…"
                : `Your pick: ${
                    effectiveYourVote !== null
                      ? (vote.options.find((item) => item.id === effectiveYourVote)?.label ??
                        effectiveYourVote)
                      : "none yet"
                  }`}
            </p>
          </section>

          <ul className="grid gap-4 md:grid-cols-3">
            {vote.options.map((option) => {
              const meta = boonMeta(option.id);
              const rarity = option.rarity ?? meta.rarity;
              const selected = effectiveYourVote === option.id;
              const pips = pipsFor(option.id);
              return (
                <li key={option.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => void selectOption(option)}
                    className={`flex h-full w-full flex-col gap-2 rounded-2xl border-2 bg-night-900/85 p-4 text-left transition hover:bg-night-800 ${
                      selected
                        ? "border-lantern-300 ring-2 ring-lantern-300/70"
                        : resolved
                          ? "border-night-700 opacity-70"
                          : "border-night-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display text-xl font-bold text-parchment-50">
                        {option.label}
                      </h2>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${RARITY_CLASS[rarity]}`}
                      >
                        {RARITY_LABEL[rarity]}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-lantern-200">
                      {tierTransition(option)}
                    </p>
                    <p className="text-sm text-parchment-200">{option.description ?? ""}</p>
                    <p className="mt-auto text-xs text-slate-400 italic">“{meta.flavor}”</p>
                    {pips.length > 0 ? (
                      <div className="mt-1 flex items-center gap-1 border-t border-night-700 pt-2">
                        <span className="sr-only">Votes:</span>
                        {pips.map((player) => (
                          <span
                            key={player.id}
                            title={player.name}
                            className="h-3 w-3 rounded-full border border-night-950"
                            style={{ backgroundColor: COLOR_HEX[player.color] }}
                          >
                            <span className="sr-only">{player.name}</span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {selected ? (
                      <p className="text-xs font-semibold text-lantern-200">Your vote</p>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <div aria-live="polite" role="status" className="sr-only">
        {announcement}
      </div>
    </main>
  );
}
