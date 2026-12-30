import type { GlyphId, RoomSnapshot } from "@grouperer/protocol";
import { useEffect, useRef, useState } from "react";
import type { CommandSender } from "../app/types.js";
import {
  buildHudModel,
  diffHudAnnouncement,
  type HudModel,
  type HudObjective,
  hudModelKey,
} from "../hud/hudModel.js";
import { errorCopy } from "../lib/errors.js";
import { emitCommand } from "../net/client.js";
import { useNetState } from "../net/hooks.js";
import { appNetStore, type NetStore } from "../net/store.js";
import { useSettings } from "../settings/settings.js";
import { BoonStrip } from "./BoonStrip.js";
import { ConfirmDialog, HelpOverlay } from "./HelpOverlay.js";
import { RoomTypeIcon, roomTypeLabel } from "./RoomTypeIcon.js";
import { COLOR_TEXT_CLASS, SymbolMark } from "./SymbolMark.js";
import { toastStore } from "./toastStore.js";

const GLYPH_SYMBOL: Readonly<Record<GlyphId, string>> = {
  moon: "☾",
  leaf: "❧",
  eye: "◉",
  key: "⚿",
  star: "★",
  spoon: "⚲",
};

const GLYPH_LABEL: Readonly<Record<GlyphId, string>> = {
  moon: "Moon",
  leaf: "Leaf",
  eye: "Eye",
  key: "Key",
  star: "Star",
  spoon: "Spoon",
};

function useHudModel(snapshot: RoomSnapshot, store: NetStore, intervalMs: number): HudModel {
  const [state, setState] = useState(() => {
    const frame = store.getLatestFrame();
    return { key: hudModelKey(snapshot, frame), model: buildHudModel(snapshot, frame) };
  });
  useEffect(() => {
    const update = (): void => {
      const frame = store.getLatestFrame();
      const key = hudModelKey(snapshot, frame);
      setState((previous) =>
        previous.key === key ? previous : { key, model: buildHudModel(snapshot, frame) },
      );
    };
    update();
    const timer = window.setInterval(update, intervalMs);
    return () => window.clearInterval(timer);
  }, [snapshot, store, intervalMs]);
  return state.model;
}

function HudMeter({
  value,
  max,
  label,
  tone = "teal",
}: {
  readonly value: number;
  readonly max: number;
  readonly label: string;
  readonly tone?: "teal" | "lantern" | "danger";
}): React.JSX.Element {
  const safeMax = Math.max(1, max);
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));
  const color =
    tone === "danger" ? "bg-danger-400" : tone === "lantern" ? "bg-lantern-400" : "bg-teal-400";
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={Math.max(0, value)}
      className="block h-2 w-full overflow-hidden rounded-full bg-night-700"
    >
      <span className={`block h-full ${color}`} style={{ width: `${String(pct)}%` }} />
    </span>
  );
}

function ObjectivePanel({ objective }: { readonly objective: HudObjective }): React.JSX.Element {
  if (objective.kind === "attack") {
    return (
      <div className="flex flex-col gap-1">
        <p className="font-display text-lg font-semibold text-parchment-50">
          Wave {objective.wave}/{objective.wavesTotal}
        </p>
        <p className="text-sm text-parchment-200">
          Enemies left <span className="font-mono text-lantern-200">{objective.enemiesLeft}</span>
        </p>
        {objective.nextWaveSeconds !== null ? (
          <p className="text-xs text-slate-400">Next wave in {objective.nextWaveSeconds}s</p>
        ) : null}
      </div>
    );
  }
  if (objective.kind === "defend") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 font-display text-base font-semibold text-parchment-50">
            <span aria-hidden="true">🔥</span> Hearth
          </p>
          <p
            className={`font-mono text-sm ${objective.critical ? "text-danger-400" : "text-parchment-100"}`}
          >
            {objective.hp}/{objective.maxHp}
          </p>
        </div>
        <HudMeter
          value={objective.hp}
          max={objective.maxHp}
          label="Hearth health"
          tone={objective.critical ? "danger" : "lantern"}
        />
        {objective.critical ? (
          <p className="text-xs font-semibold text-danger-400">Critical!</p>
        ) : null}
        <div className="flex items-center gap-2">
          <HudMeter value={objective.timerSeconds} max={60} label="Defend timer" tone="teal" />
          <span className="min-w-9 text-right font-mono text-xs text-parchment-200">
            {objective.timerSeconds}s
          </span>
        </div>
      </div>
    );
  }
  if (objective.kind === "rune") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-base font-semibold text-parchment-50">Rune Relay</p>
          <p className="font-mono text-xs text-lantern-200">
            {objective.completed}/{objective.total}
          </p>
        </div>
        <ol className="flex items-center gap-1.5">
          {objective.chips.map((chip) => (
            <li
              key={`${String(chip.index)}-${chip.glyph}`}
              aria-label={`${GLYPH_LABEL[chip.glyph]} ${chip.state}`}
              className={`flex h-8 w-8 items-center justify-center rounded-full border text-base ${
                chip.state === "completed"
                  ? "border-teal-400 bg-teal-400/25 text-teal-200"
                  : chip.state === "active"
                    ? "border-lantern-300 bg-lantern-400/25 text-lantern-200 ring-2 ring-lantern-300/60"
                    : "border-night-700 bg-night-900/70 text-slate-400"
              }`}
            >
              <span aria-hidden="true">{GLYPH_SYMBOL[chip.glyph]}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (objective.kind === "ember") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <p className="font-display text-base font-semibold text-parchment-50">Ember Delivery</p>
          <p className="font-mono text-xs text-lantern-200">
            {objective.delivered}/{objective.total}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="sr-only">Ember sockets</span>
          {objective.sockets.map((socket) => (
            <span
              key={socket.id}
              title={`${GLYPH_LABEL[socket.glyph]} socket ${socket.delivered ? "delivered" : "empty"}`}
              className={`flex h-7 w-7 items-center justify-center rounded-md border text-sm ${
                socket.delivered
                  ? "border-lantern-300 bg-lantern-400/25 text-lantern-200"
                  : "border-night-700 bg-night-900/70 text-slate-400"
              }`}
            >
              <span className="sr-only">
                {GLYPH_LABEL[socket.glyph]} socket {socket.delivered ? "delivered" : "empty"}
              </span>
              <span aria-hidden="true">{GLYPH_SYMBOL[socket.glyph]}</span>
            </span>
          ))}
        </div>
        {objective.localCarrying ? (
          <p className="text-xs font-semibold text-lantern-200">
            Carrying ember — find its matching socket
          </p>
        ) : null}
      </div>
    );
  }
  const elite = objective.kind === "elite";
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-base font-semibold text-parchment-50">{objective.name}</p>
        <p className="font-mono text-xs text-parchment-200">
          {objective.hp}/{objective.maxHp}
        </p>
      </div>
      <HudMeter
        value={objective.hp}
        max={objective.maxHp}
        label={`${objective.name} health`}
        tone={elite ? "lantern" : "danger"}
      />
      {!elite ? (
        <div className="flex items-center gap-1.5">
          <span className="sr-only">Boss phases</span>
          {[1, 2, 3].map((phase) => (
            <span
              key={phase}
              className={`h-2 w-6 rounded-full ${
                phase === objective.phase
                  ? "bg-danger-400"
                  : phase < objective.phase
                    ? "bg-lantern-400"
                    : "bg-night-700"
              }`}
            >
              <span className="sr-only">
                Phase {phase}{" "}
                {phase === objective.phase
                  ? "active"
                  : phase < objective.phase
                    ? "cleared"
                    : "upcoming"}
              </span>
            </span>
          ))}
          <span className="ml-1 text-xs text-slate-400">Phase {objective.phase}/3</span>
        </div>
      ) : null}
    </div>
  );
}

export interface RoomHudProps {
  readonly snapshot: RoomSnapshot;
  readonly store?: NetStore;
  readonly send?: CommandSender;
  readonly pollIntervalMs?: number;
}

export function RoomHud({
  snapshot,
  store = appNetStore,
  send = emitCommand,
  pollIntervalMs = 125,
}: RoomHudProps): React.JSX.Element {
  const model = useHudModel(snapshot, store, pollIntervalMs);
  const settings = useSettings();
  const netState = useNetState(store);
  const previousModelRef = useRef<HudModel | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  useEffect(() => {
    const previous = previousModelRef.current;
    previousModelRef.current = model;
    const message = diffHudAnnouncement(previous, model);
    if (message !== null) setAnnouncement(message);
  }, [model]);

  useEffect(() => {
    if (netState.connection.status === "reconnecting") {
      setHelpOpen(false);
      setConfirmAbandon(false);
    }
  }, [netState.connection.status]);

  const overlayOpen = helpOpen || confirmAbandon;
  useEffect(() => {
    store.setInputBlocked(overlayOpen);
    return () => {
      store.setInputBlocked(false);
    };
  }, [overlayOpen, store]);

  useEffect(() => {
    if (overlayOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" || event.key === "?") {
        event.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [overlayOpen]);

  const isHost = snapshot.room.hostId === snapshot.you.playerId;
  const handleAbandon = async (): Promise<void> => {
    setConfirmAbandon(false);
    setHelpOpen(false);
    const result = await send("run:abandon", {});
    if (!result.ok) {
      const copy = errorCopy(result.error.code, result.error.message);
      if (copy.length > 0) toastStore.add(copy, "error");
    }
  };

  const localStatus = model.local?.status ?? "up";
  const objectiveTitle =
    model.objective.kind === "defend"
      ? "Defend"
      : model.objective.kind === "rune"
        ? "Rune Relay"
        : model.objective.kind === "ember"
          ? "Ember Delivery"
          : model.objective.kind === "attack"
            ? "Attack"
            : roomTypeLabel(model.roomType);

  return (
    <>
      <div className="pointer-events-none absolute inset-0 z-10 select-none text-parchment-50">
        {model.subPhase === "intro" ? (
          <section
            data-testid="room-intro"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-night-950/80 p-6 text-center"
          >
            <RoomTypeIcon type={model.roomType} size="lg" />
            <p className="text-xs font-semibold tracking-[0.25em] text-lantern-400 uppercase">
              {roomTypeLabel(model.roomType)} room
            </p>
            <h1 className="font-display text-4xl font-bold text-lantern-300">{model.roomTitle}</h1>
            <p className="max-w-lg text-sm text-parchment-200">{model.roomObjectiveText}</p>
            {settings.showControlHints ? (
              <p className="mt-2 text-xs text-slate-300">
                WASD move · Mouse aim + fire · Space dash · Hold E revive / interact
              </p>
            ) : null}
          </section>
        ) : null}

        {/* Top center objective panel */}
        <section
          aria-label="Objective"
          data-testid="objective-panel"
          className="absolute top-3 left-1/2 w-[min(92vw,360px)] -translate-x-1/2 rounded-2xl border border-night-700 bg-night-900/85 px-4 py-2.5 shadow-lg shadow-black/40 safe-top"
        >
          <p className="text-[10px] font-semibold tracking-[0.2em] text-lantern-400 uppercase">
            {objectiveTitle}
          </p>
          <ObjectivePanel objective={model.objective} />
        </section>

        {/* Top left team panel */}
        <section
          aria-label="Team"
          data-testid="team-panel"
          className="absolute top-3 left-3 flex w-[min(48vw,260px)] flex-col gap-1 rounded-2xl border border-night-700 bg-night-900/80 p-2 shadow-lg shadow-black/40 safe-top safe-left"
        >
          <ul className="flex flex-col gap-1">
            {model.team.map((row) => (
              <li
                key={row.playerId}
                data-testid={`team-row-${row.playerId}`}
                className={`rounded-lg border px-2 py-1 text-xs ${
                  row.isYou
                    ? "border-lantern-400/70 bg-night-800"
                    : "border-night-700/70 bg-night-900/40"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <SymbolMark symbol={row.symbol} color={row.color} size="sm" />
                  <span
                    className={`min-w-0 flex-1 truncate font-semibold ${COLOR_TEXT_CLASS[row.color]}`}
                  >
                    {row.name}
                    {row.isYou ? " (you)" : ""}
                  </span>
                  {row.carryingEmber ? (
                    <span title="Carrying ember" className="text-lantern-300">
                      <span aria-hidden="true">✦</span>
                      <span className="sr-only">Carrying ember</span>
                    </span>
                  ) : null}
                  <span
                    className={`shrink-0 font-mono text-[10px] ${
                      row.status === "down"
                        ? "text-danger-400"
                        : row.status === "out"
                          ? "text-slate-400"
                          : "text-teal-300"
                    }`}
                  >
                    {row.statusLabel}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <span className="min-w-0 flex-1">
                    <HudMeter
                      value={row.hp}
                      max={row.maxHp}
                      label={`${row.name} health`}
                      tone={row.status === "down" ? "danger" : "teal"}
                    />
                  </span>
                  <span className="w-12 text-right font-mono text-[10px] text-slate-300">
                    {row.hp}/{row.maxHp}
                  </span>
                </div>
                {row.status === "down" && row.reviveProgressTicks > 0 ? (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-night-700">
                    <span
                      role="progressbar"
                      aria-label={`Revive progress for ${row.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(row.reviveProgressPct)}
                      className="block h-full bg-teal-400"
                      style={{ width: `${String(row.reviveProgressPct)}%` }}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>

        {/* Top right boons, seed, help */}
        <section
          aria-label="Boon strip and help"
          className="absolute top-3 right-3 flex max-w-[46vw] flex-col items-end gap-1.5 safe-top safe-right"
        >
          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              aria-label="Open help"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full border border-lantern-400/60 bg-night-800/90 text-lg font-bold text-lantern-200 hover:bg-night-700"
              onClick={() => setHelpOpen(true)}
            >
              ?
            </button>
          </div>
          <div className="pointer-events-auto">
            <BoonStrip boons={snapshot.run?.boons ?? []} />
          </div>
          <p className="rounded bg-night-900/70 px-1.5 py-0.5 font-mono text-[10px] text-parchment-200">
            GRP-{model.seed}
          </p>
        </section>

        {/* Contextual interact prompt */}
        {model.prompt !== null && !model.out && localStatus === "up" ? (
          <div
            data-testid="interact-prompt"
            className="absolute bottom-24 left-1/2 flex w-[min(86vw,300px)] -translate-x-1/2 flex-col items-center gap-1 rounded-xl border border-lantern-400/60 bg-night-900/90 px-3 py-2 text-center text-sm"
          >
            <p className="font-semibold text-lantern-200">{model.prompt.label}</p>
            {model.prompt.kind === "revive" ? (
              <span className="w-full">
                <HudMeter
                  value={model.prompt.progressPct}
                  max={100}
                  label="Revive progress"
                  tone="teal"
                />
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Dash/fire readiness indicator */}
        <div
          data-testid="dash-indicator"
          className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-night-700 bg-night-900/80 px-3 py-1 text-[10px] text-parchment-200"
        >
          <span className={model.dashReady ? "text-teal-300" : "text-slate-400"}>
            Dash {model.dashReady ? "ready" : `${(model.dashCooldownTicks * 0.05).toFixed(1)}s`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-lantern-300">Fire ready</span>
        </div>

        {model.lowHp && !model.out && model.downed === null ? (
          <div
            data-testid="low-hp-vignette"
            className="absolute inset-0"
            style={{ boxShadow: "inset 0 0 120px 30px rgba(255, 60, 60, 0.35)" }}
          />
        ) : null}

        {model.downed !== null ? (
          <section
            data-testid="downed-overlay"
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55 text-center"
          >
            <div
              className="absolute inset-0"
              style={{ boxShadow: "inset 0 0 140px 40px rgba(160, 20, 20, 0.55)" }}
            />
            <div className="relative flex flex-col items-center gap-2 rounded-2xl border border-danger-400/60 bg-night-900/90 px-5 py-4">
              <h2 className="font-display text-2xl font-bold text-danger-400">
                DOWN — crawl to an ally
              </h2>
              <p className="text-sm text-parchment-200">Hold E beside a downed friend to revive.</p>
              <span className="w-56">
                <HudMeter
                  value={100 - model.downed.bleedoutPct}
                  max={100}
                  label="Bleed-out time"
                  tone="danger"
                />
              </span>
              <p className="font-mono text-sm text-parchment-100">
                Out in {model.downed.bleedoutSeconds}s
              </p>
            </div>
          </section>
        ) : null}

        {model.out ? (
          <section
            data-testid="out-overlay"
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 text-center"
          >
            <h2 className="font-display text-2xl font-bold text-parchment-100">
              OUT UNTIL NEXT ROOM — spectating
            </h2>
            <p className="text-sm text-parchment-200">Your allies fight on.</p>
          </section>
        ) : null}

        <div aria-live="polite" role="status" data-testid="hud-live" className="sr-only">
          {announcement}
        </div>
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
    </>
  );
}
