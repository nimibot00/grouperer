import type { MapNodeView, RoomSnapshot } from "@grouperer/protocol";
import { useEffect, useState } from "react";
import { countdownPercent, formatCountdown, useServerCountdown } from "../lib/countdown.js";
import { errorCopy } from "../lib/errors.js";
import { emitCommand } from "../net/client.js";
import { BoonStrip } from "../ui/BoonStrip.js";
import { RoomTypeIcon, roomTypeLabel, roomTypeObjective } from "../ui/RoomTypeIcon.js";
import { COLOR_HEX } from "../ui/SymbolMark.js";
import { TeamMiniHp } from "../ui/TeamMiniHp.js";
import { toastStore } from "../ui/toastStore.js";
import type { CommandSender } from "./types.js";

const VOTE_TOTAL_MS = 20_000;
const SINGLE_OPTION_TOTAL_MS = 3_000;

function layerTopPercent(layer: number): number {
  return 92 - ((layer - 1) / 5) * 84;
}

function nodeAccessibleName(node: MapNodeView, reachable: boolean): string {
  return `Layer ${String(node.layer)}, ${roomTypeLabel(node.type)} room, ${node.name}${reachable ? ", reachable" : ""}`;
}

function mapObjectiveForSnapshot(snapshot: RoomSnapshot): string {
  const node = snapshot.map?.nodes.find((item) => item.id === snapshot.run?.currentNodeId);
  return node ? roomTypeObjective(node.type) : "Vote for the next room on the lantern map.";
}

export interface MapPageProps {
  readonly snapshot: RoomSnapshot;
  readonly send?: CommandSender;
  readonly now?: () => number;
}

export function MapPage({
  snapshot,
  send = emitCommand,
  now = Date.now,
}: MapPageProps): React.JSX.Element {
  const map = snapshot.map;
  const vote = snapshot.vote?.kind === "map" ? snapshot.vote : undefined;
  const singleOption = snapshot.singleOption;
  const youId = snapshot.you.playerId;
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [pendingVote, setPendingVote] = useState<{ voteId: string; option: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const deadlineMs = vote?.deadlineMs ?? singleOption?.deadlineMs ?? snapshot.serverNow;
  const resetKey = vote
    ? `${String(snapshot.v)}:${vote.id}:${String(vote.deadlineMs)}`
    : `${String(snapshot.v)}:single:${String(singleOption?.nodeId ?? "")}:${String(deadlineMs)}`;
  const remainingMs = useServerCountdown(deadlineMs, snapshot.serverNow, resetKey, now);

  const effectiveYourVote =
    pendingVote !== null && vote !== undefined && pendingVote.voteId === vote.id
      ? pendingVote.option
      : (vote?.yourVote ?? null);

  const votesByPlayer: Record<string, string> = vote ? { ...vote.votes } : {};
  if (vote !== undefined && effectiveYourVote !== null) {
    votesByPlayer[youId] = effectiveYourVote;
  }
  const votedCount = Object.keys(votesByPlayer).length;
  const allVoted =
    vote !== undefined && vote.connectedCount > 0 && votedCount >= vote.connectedCount;
  const resolved = vote !== undefined && allVoted;

  useEffect(() => {
    if (vote === undefined) {
      if (singleOption !== undefined) {
        setAnnouncement(`Only one path ahead: ${singleOption.nodeId}. Entering automatically.`);
      }
      return;
    }
    const labels = vote.options.map((option) => option.label).join(" or ");
    setAnnouncement(`Vote open: choose ${labels}.`);
  }, [vote, singleOption]);

  useEffect(() => {
    if (vote === undefined) return;
    if (effectiveYourVote !== null) {
      const option = vote.options.find((item) => item.id === effectiveYourVote);
      if (option) setAnnouncement(`You voted for ${option.label}.`);
    }
  }, [effectiveYourVote, vote]);

  useEffect(() => {
    if (resolved) setAnnouncement("Vote resolved.");
  }, [resolved]);

  if (map === undefined) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <p className="text-sm text-parchment-200">Waiting for the lantern map…</p>
      </main>
    );
  }

  const reachableSet = new Set(map.reachable);
  const clearedSet = new Set(snapshot.run?.clearedNodeIds ?? []);
  const currentId = map.current;
  const previewNode = map.nodes.find((node) => node.id === previewId) ?? null;
  const couldEnter = singleOption !== undefined && snapshot.room.hostId === youId;

  const reportError = (code: string, message: string): void => {
    const copy = errorCopy(code, message);
    if (copy.length > 0) toastStore.add(copy, "error");
  };

  const selectNode = async (node: MapNodeView): Promise<void> => {
    if (vote === undefined || !reachableSet.has(node.id)) return;
    if (resolved) return;
    if (effectiveYourVote === node.id) return;
    setPendingVote({ voteId: vote.id, option: node.id });
    const result = await send("vote:cast", { voteId: vote.id, option: node.id });
    if (!result.ok) {
      if (result.error.code === "VOTE_CLOSED") return;
      setPendingVote(null);
      reportError(result.error.code, result.error.message);
    }
  };

  const enterNow = async (): Promise<void> => {
    const result = await send("map:enter", {});
    if (!result.ok) reportError(result.error.code, result.error.message);
  };

  const totalMs = vote ? VOTE_TOTAL_MS : SINGLE_OPTION_TOTAL_MS;
  const percent = countdownPercent(remainingMs, totalMs);
  const pipsFor = (nodeId: string) =>
    snapshot.players.filter((player) => votesByPlayer[player.id] === nodeId);

  const singleOptionNode =
    singleOption !== undefined
      ? map.nodes.find((node) => node.id === singleOption.nodeId)
      : undefined;

  return (
    <main
      data-testid="screen-map"
      className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-5 px-3 py-5 sm:px-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.25em] text-lantern-400 uppercase">
            Lantern map
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-lantern-300">
            Choose the next room
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Seed{" "}
            <span className="font-mono tracking-wider text-parchment-200">
              GRP-{snapshot.run?.seed ?? "------"}
            </span>
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <BoonStrip boons={snapshot.run?.boons ?? []} />
          <TeamMiniHp snapshot={snapshot} />
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(240px,0.85fr)]">
        <section
          aria-label="Lantern map"
          className="relative min-h-[460px] overflow-hidden rounded-2xl border border-night-700 bg-[radial-gradient(circle_at_50%_35%,#1d2635_0%,#0d1117_70%)] p-4 sm:min-h-[540px]"
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <title>Paths between rooms</title>
            {map.edges.map(([fromId, toId]) => {
              const from = map.nodes.find((node) => node.id === fromId);
              const to = map.nodes.find((node) => node.id === toId);
              if (!from || !to) return null;
              const bright =
                (clearedSet.has(fromId) && clearedSet.has(toId)) ||
                (currentId === fromId && clearedSet.has(toId)) ||
                (currentId === toId && clearedSet.has(fromId));
              return (
                <line
                  key={`${fromId}-${toId}`}
                  x1={from.x * 100}
                  y1={layerTopPercent(from.layer)}
                  x2={to.x * 100}
                  y2={layerTopPercent(to.layer)}
                  stroke={bright ? "#ffd27a" : "#2c3a4f"}
                  strokeWidth={bright ? 1.1 : 0.7}
                  strokeDasharray={bright ? undefined : "2 1.5"}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>

          {map.nodes.map((node) => {
            const reachable = reachableSet.has(node.id);
            const isCurrent = currentId === node.id;
            const cleared = clearedSet.has(node.id);
            const selected = effectiveYourVote === node.id;
            const pips = pipsFor(node.id);
            return (
              <button
                key={node.id}
                type="button"
                aria-label={nodeAccessibleName(node, reachable)}
                aria-pressed={selected}
                aria-disabled={!reachable}
                onMouseEnter={() => setPreviewId(node.id)}
                onFocus={() => setPreviewId(node.id)}
                onClick={() => {
                  setPreviewId(node.id);
                  void selectNode(node);
                }}
                style={{
                  left: `${String(Math.max(7, Math.min(93, node.x * 100)))}%`,
                  top: `${String(layerTopPercent(node.layer))}%`,
                }}
                className={`absolute flex min-h-11 min-w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 p-1 transition ${
                  selected
                    ? "border-lantern-300 bg-lantern-400/30 ring-2 ring-lantern-300"
                    : reachable
                      ? "border-lantern-400/80 bg-night-800 shadow-[0_0_16px_rgba(255,179,71,0.35)] hover:bg-night-700"
                      : cleared
                        ? "border-teal-400/60 bg-night-900/80"
                        : "border-night-700 bg-night-900/70 opacity-80"
                } ${isCurrent ? "outline outline-2 outline-offset-2 outline-parchment-200" : ""} ${
                  !reachable && !cleared ? "cursor-default" : ""
                }`}
              >
                <RoomTypeIcon type={node.type} size="md" />
                {isCurrent ? (
                  <span className="absolute -top-5 text-[10px] font-semibold text-parchment-200">
                    Here
                  </span>
                ) : null}
                {pips.length > 0 ? (
                  <span className="absolute -bottom-3 left-1/2 flex -translate-x-1/2 gap-0.5 rounded-full bg-night-950/90 px-1 py-0.5">
                    {pips.map((player) => (
                      <span
                        key={player.id}
                        className="h-2.5 w-2.5 rounded-full border border-night-950"
                        style={{ backgroundColor: COLOR_HEX[player.color] }}
                        title={player.name}
                      />
                    ))}
                  </span>
                ) : null}
              </button>
            );
          })}
        </section>

        <aside className="flex flex-col gap-4">
          <section className="rounded-2xl border border-night-700 bg-night-900/80 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">Room preview</h2>
              <RoomTypeIcon type={previewNode?.type ?? "attack"} size="sm" />
            </div>
            {previewNode ? (
              <div className="mt-2 space-y-1 text-sm">
                <p className="font-semibold text-parchment-50">{previewNode.name}</p>
                <p className="text-xs text-lantern-200">
                  Layer {previewNode.layer} · {roomTypeLabel(previewNode.type)} room
                  {previewNode.eliteKind ? ` · ${previewNode.eliteKind}` : ""}
                </p>
                <p className="text-xs text-parchment-200">{roomTypeObjective(previewNode.type)}</p>
                {reachableSet.has(previewNode.id) ? (
                  <p className="text-xs text-teal-300">Reachable now</p>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-sm text-slate-400">
                Hover, focus or tap a room to preview it. Only glowing rooms can be voted on.
              </p>
            )}
          </section>

          <section
            aria-label="Vote status"
            className="rounded-2xl border border-night-700 bg-night-900/80 p-4"
          >
            {vote !== undefined ? (
              <>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-parchment-50">
                    {resolved ? "Resolved" : "Voting"}
                  </span>
                  <span className="font-mono text-lantern-200">
                    <span className="sr-only">Vote countdown: </span>
                    {resolved ? "Resolved" : formatCountdown(remainingMs)}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-night-700">
                  <div
                    className="h-full bg-lantern-400 transition-[width] duration-200"
                    style={{ width: `${String(percent)}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  {resolved
                    ? "Locking in the group's choice…"
                    : `Your pick: ${
                        effectiveYourVote !== null
                          ? (vote.options.find((item) => item.id === effectiveYourVote)?.label ??
                            effectiveYourVote)
                          : "none yet"
                      }`}
                </p>
                <ul className="mt-3 space-y-1 text-xs text-parchment-200">
                  {snapshot.players.map((player) => {
                    const choice = votesByPlayer[player.id];
                    const option = vote.options.find((item) => item.id === choice);
                    return (
                      <li key={player.id} className="flex items-center justify-between gap-2">
                        <span>{player.name}</span>
                        <span className="text-slate-400">{option?.label ?? "thinking…"}</span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : singleOption !== undefined ? (
              <>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-parchment-50">Next room</span>
                  <span className="font-mono text-lantern-200">
                    <span className="sr-only">Countdown to enter: </span>
                    {formatCountdown(remainingMs)}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-night-700">
                  <div
                    className="h-full bg-lantern-400 transition-[width] duration-200"
                    style={{ width: `${String(percent)}%` }}
                  />
                </div>
                <p className="mt-2 text-sm text-parchment-200">
                  {singleOptionNode
                    ? `${singleOptionNode.name} · ${roomTypeObjective(singleOptionNode.type)}`
                    : "Only one path ahead."}
                </p>
                {couldEnter ? (
                  <button
                    type="button"
                    onClick={() => void enterNow()}
                    className="mt-3 min-h-11 w-full rounded-lg bg-lantern-400 px-4 py-2 font-semibold text-night-950 hover:bg-lantern-300"
                  >
                    Enter now
                  </button>
                ) : (
                  <p className="mt-3 text-xs text-slate-400">Waiting for the host to enter…</p>
                )}
              </>
            ) : (
              <p className="text-sm text-parchment-200">Waiting for the next vote…</p>
            )}
          </section>

          <section className="rounded-2xl border border-night-700 bg-night-900/60 p-4 text-xs text-parchment-200">
            <p className="font-semibold text-parchment-50">Current objective</p>
            <p className="mt-1">{mapObjectiveForSnapshot(snapshot)}</p>
          </section>
        </aside>
      </div>

      <div aria-live="polite" className="sr-only" role="status">
        {announcement}
      </div>
    </main>
  );
}
