import type {
  Color,
  EnemyTuple,
  GameFrame,
  GlyphId,
  ObjectiveState,
  PlayerTuple,
  RoomSnapshot,
  RoomSubPhase,
  RoomType,
  SymbolName,
} from "@grouperer/protocol";
import { actorIdForColor } from "../lib/players.js";

export type HudStatus = "up" | "down" | "out";

export interface HudTeamRow {
  readonly playerId: string;
  readonly actorId: number;
  readonly name: string;
  readonly color: Color;
  readonly symbol: SymbolName;
  readonly isYou: boolean;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly status: HudStatus;
  readonly statusLabel: string;
  readonly bleedoutTicks: number;
  readonly bleedoutSeconds: number;
  readonly reviveProgressTicks: number;
  readonly reviveProgressPct: number;
  readonly reviveTicks: number;
  readonly carryingEmber: boolean;
  readonly braced: boolean;
  readonly dashing: boolean;
  readonly dashCooldownTicks: number;
  readonly dashReady: boolean;
}

export interface HudRuneChip {
  readonly index: number;
  readonly glyph: GlyphId;
  readonly state: "completed" | "active" | "upcoming";
}

export type HudObjective =
  | {
      readonly kind: "attack";
      readonly wave: number;
      readonly wavesTotal: number;
      readonly alive: number;
      readonly pending: number;
      readonly enemiesLeft: number;
      readonly nextWaveSeconds: number | null;
    }
  | {
      readonly kind: "defend";
      readonly hp: number;
      readonly maxHp: number;
      readonly hpPct: number;
      readonly critical: boolean;
      readonly timerSeconds: number;
    }
  | {
      readonly kind: "rune";
      readonly seq: readonly GlyphId[];
      readonly activeIndex: number;
      readonly completed: number;
      readonly total: number;
      readonly chips: readonly HudRuneChip[];
    }
  | {
      readonly kind: "ember";
      readonly delivered: number;
      readonly total: number;
      readonly sockets: readonly {
        readonly id: number;
        readonly glyph: GlyphId;
        readonly delivered: boolean;
      }[];
      readonly embers: readonly {
        readonly id: number;
        readonly carrierId: number;
        readonly socketId: number;
        readonly pickupLockTicks: number;
      }[];
      readonly localCarrying: boolean;
    }
  | {
      readonly kind: "elite";
      readonly eliteKind: "bully" | "roller";
      readonly name: string;
      readonly hp: number;
      readonly maxHp: number;
      readonly hpPct: number;
    }
  | {
      readonly kind: "boss";
      readonly name: string;
      readonly phase: number;
      readonly hp: number;
      readonly maxHp: number;
      readonly hpPct: number;
    };

export interface HudPrompt {
  readonly kind: "deposit" | "revive" | "pickup";
  readonly label: string;
  readonly targetActorId: number | null;
  readonly progressPct: number;
}

export interface HudDownedOverlay {
  readonly bleedoutSeconds: number;
  readonly bleedoutPct: number;
}

export interface HudModel {
  readonly snapshotVersion: number;
  readonly frameTick: number;
  readonly subPhase: RoomSubPhase;
  readonly roomType: RoomType;
  readonly roomTitle: string;
  readonly roomObjectiveText: string;
  readonly seed: string;
  readonly objective: HudObjective;
  readonly team: readonly HudTeamRow[];
  readonly local: HudTeamRow | undefined;
  readonly localActorId: number;
  readonly prompt: HudPrompt | null;
  readonly downed: HudDownedOverlay | null;
  readonly out: boolean;
  readonly lowHp: boolean;
  readonly dashCooldownTicks: number;
  readonly dashReady: boolean;
}

const BLEEDOUT_TICKS = 500;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function statusFromCode(code: number): HudStatus {
  if (code === 1) return "down";
  if (code === 2) return "out";
  return "up";
}

function helpingHandsTier(snapshot: RoomSnapshot): number {
  const boon = snapshot.run?.boons.find((item) => item.id === "helping_hands");
  if (boon === undefined) return 0;
  return Math.max(0, Math.min(2, Math.trunc(boon.tier)));
}

export function reviveTicksForSnapshot(snapshot: RoomSnapshot): number {
  const tier = helpingHandsTier(snapshot);
  const seconds = 2.5 * (1 - 0.25 * tier);
  return Math.max(1, Math.round(seconds / 0.05));
}

function findTuple(frame: GameFrame | null, actorId: number): PlayerTuple | undefined {
  return frame?.p.find((tuple) => tuple[0] === actorId);
}

function idleObjectiveFor(
  kind: "attack" | "defend" | "puzzle_rune" | "puzzle_ember" | "elite" | "boss",
): HudObjective {
  switch (kind) {
    case "defend":
      return { kind: "defend", hp: 0, maxHp: 180, hpPct: 0, critical: true, timerSeconds: 0 };
    case "puzzle_rune":
      return { kind: "rune", seq: [], activeIndex: 0, completed: 0, total: 0, chips: [] };
    case "puzzle_ember":
      return {
        kind: "ember",
        delivered: 0,
        total: 0,
        sockets: [],
        embers: [],
        localCarrying: false,
      };
    case "elite":
      return {
        kind: "elite",
        eliteKind: "bully",
        name: "The Big Bully",
        hp: 0,
        maxHp: 1,
        hpPct: 0,
      };
    case "boss":
      return { kind: "boss", name: "The Long Night", phase: 1, hp: 0, maxHp: 1, hpPct: 0 };
    default:
      return {
        kind: "attack",
        wave: 1,
        wavesTotal: 1,
        alive: 0,
        pending: 0,
        enemiesLeft: 0,
        nextWaveSeconds: null,
      };
  }
}

function buildObjective(
  snapshot: RoomSnapshot,
  frame: GameFrame | null,
  localActorId: number,
  eliteEnemy: EnemyTuple | undefined,
  bossEnemy: EnemyTuple | undefined,
): HudObjective {
  const objective: ObjectiveState | undefined = frame?.o;
  if (objective === undefined) {
    return idleObjectiveFor(snapshot.roomScene?.objectiveKind ?? "attack");
  }
  switch (objective.k) {
    case "attack":
      return {
        kind: "attack",
        wave: objective.wave,
        wavesTotal: objective.wavesTotal,
        alive: objective.alive,
        pending: objective.pending,
        enemiesLeft: objective.alive + objective.pending,
        nextWaveSeconds:
          objective.nextWaveTicks !== undefined ? Math.ceil(objective.nextWaveTicks * 0.05) : null,
      };
    case "defend": {
      const hp = objective.hearth[2];
      const maxHp = Math.max(1, objective.hearth[3]);
      const hpPct = clamp((hp / maxHp) * 100, 0, 100);
      return {
        kind: "defend",
        hp,
        maxHp,
        hpPct,
        critical: hp / maxHp < 0.3,
        timerSeconds: Math.ceil(objective.timerTicks * 0.05),
      };
    }
    case "rune": {
      const total = objective.seq.length;
      const activeIndex = clamp(objective.activeIndex, 0, total);
      const chips: HudRuneChip[] = objective.seq.map((glyph, index) => ({
        index,
        glyph,
        state: index < activeIndex ? "completed" : index === activeIndex ? "active" : "upcoming",
      }));
      return {
        kind: "rune",
        seq: objective.seq,
        activeIndex,
        completed: activeIndex,
        total,
        chips,
      };
    }
    case "ember": {
      const sockets = objective.sockets.map((socket) => ({
        id: socket[0],
        glyph: socket[3],
        delivered: socket[4] === 1,
      }));
      const embers = objective.embers.map((ember) => ({
        id: ember[0],
        x: ember[1],
        z: ember[2],
        carrierId: ember[3],
        socketId: ember[4],
        pickupLockTicks: ember[5],
      }));
      return {
        kind: "ember",
        delivered: sockets.filter((socket) => socket.delivered).length,
        total: sockets.length,
        sockets,
        embers: embers.map((ember) => ({
          id: ember.id,
          carrierId: ember.carrierId,
          socketId: ember.socketId,
          pickupLockTicks: ember.pickupLockTicks,
        })),
        localCarrying: embers.some((ember) => ember.carrierId === localActorId),
      };
    }
    case "elite": {
      const hp = eliteEnemy?.[6] ?? 0;
      const maxHp = Math.max(1, eliteEnemy?.[7] ?? 1);
      return {
        kind: "elite",
        eliteKind: objective.eliteKind,
        name: objective.eliteKind === "roller" ? "The Big Roller" : "The Big Bully",
        hp,
        maxHp,
        hpPct: clamp((hp / maxHp) * 100, 0, 100),
      };
    }
    case "boss": {
      const hp = bossEnemy?.[6] ?? 0;
      const maxHp = Math.max(1, bossEnemy?.[7] ?? 1);
      return {
        kind: "boss",
        name: "The Long Night",
        phase: objective.phase,
        hp,
        maxHp,
        hpPct: clamp((hp / maxHp) * 100, 0, 100),
      };
    }
  }
}

function statusLabelFor(status: HudStatus, bleedoutSeconds: number): string {
  if (status === "down") return `DOWN ${String(bleedoutSeconds)}s`;
  if (status === "out") return "OUT";
  return "UP";
}

function buildTeam(
  snapshot: RoomSnapshot,
  frame: GameFrame | null,
  reviveTicks: number,
): HudTeamRow[] {
  return snapshot.players.map((player) => {
    const actorId = actorIdForColor(player.color);
    const tuple = findTuple(frame, actorId);
    const hp = tuple?.[5] ?? player.hp ?? 0;
    const maxHp = Math.max(1, tuple?.[6] ?? player.maxHp ?? 1);
    const status = tuple !== undefined ? statusFromCode(tuple[7]) : (player.status ?? "up");
    const bleedoutTicks = tuple?.[11] ?? 0;
    const bleedoutSeconds = Math.ceil(bleedoutTicks * 0.05);
    const reviveProgressTicks = tuple?.[10] ?? 0;
    const flags = tuple?.[8] ?? 0;
    const dashCooldownTicks = tuple?.[9] ?? 0;
    return {
      playerId: player.id,
      actorId,
      name: player.name,
      color: player.color,
      symbol: player.symbol,
      isYou: player.id === snapshot.you.playerId,
      isHost: player.isHost,
      connected: player.connected,
      hp,
      maxHp,
      status,
      statusLabel: statusLabelFor(status, bleedoutSeconds),
      bleedoutTicks,
      bleedoutSeconds,
      reviveProgressTicks,
      reviveProgressPct: clamp((reviveProgressTicks / reviveTicks) * 100, 0, 100),
      reviveTicks,
      carryingEmber: (flags & (1 << 3)) !== 0,
      braced: (flags & (1 << 0)) !== 0,
      dashing: (flags & (1 << 1)) !== 0,
      dashCooldownTicks,
      dashReady: dashCooldownTicks === 0,
    };
  });
}

function distance(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function buildPrompt(
  frame: GameFrame | null,
  localActorId: number,
  localTuple: PlayerTuple | undefined,
  localStatus: HudStatus,
  objective: HudObjective,
  team: readonly HudTeamRow[],
): HudPrompt | null {
  if (frame === null || localTuple === undefined || localStatus !== "up") return null;
  const lx = localTuple[1];
  const lz = localTuple[2];
  const flags = localTuple[8];
  const carrying = (flags & (1 << 3)) !== 0;

  // 1. Deposit (carrying ember within 1.6 u of its matching socket).
  if (objective.kind === "ember" && carrying) {
    const carried = objective.embers.find((ember) => ember.carrierId === localActorId);
    const socket = carried
      ? objective.sockets.find((candidate) => candidate.id === carried.socketId)
      : undefined;
    const rawSocket =
      frame.o.k === "ember"
        ? frame.o.sockets.find((candidate) => candidate[0] === carried?.socketId)
        : undefined;
    if (socket !== undefined && rawSocket !== undefined) {
      if (distance(lx, lz, rawSocket[1], rawSocket[2]) <= 1.6) {
        return { kind: "deposit", label: "[Hold E] Deposit", targetActorId: null, progressPct: 0 };
      }
    }
  }

  // 2. Revive nearest downed ally within 2.2 u.
  let reviveTarget: HudTeamRow | undefined;
  let reviveDistance = Number.POSITIVE_INFINITY;
  for (const row of team) {
    if (row.status !== "down") continue;
    const tuple = findTuple(frame, row.actorId);
    if (tuple === undefined) continue;
    const d = distance(lx, lz, tuple[1], tuple[2]);
    if (d <= 2.2 && d < reviveDistance) {
      reviveDistance = d;
      reviveTarget = row;
    }
  }
  if (reviveTarget !== undefined) {
    return {
      kind: "revive",
      label: "[Hold E] Revive",
      targetActorId: reviveTarget.actorId,
      progressPct: reviveTarget.reviveProgressPct,
    };
  }

  // 3. Pick up a nearby unlocked ember within 1.4 u.
  if (objective.kind === "ember" && !carrying && frame.o.k === "ember") {
    let pickup: { readonly id: number; readonly d: number } | null = null;
    for (const ember of frame.o.embers) {
      const carrierId = ember[3];
      const pickupLockTicks = ember[5];
      if (carrierId !== -1 || pickupLockTicks > 0) continue;
      const d = distance(lx, lz, ember[1], ember[2]);
      if (d <= 1.4 && (pickup === null || d < pickup.d)) pickup = { id: ember[0], d };
    }
    if (pickup !== null) {
      return {
        kind: "pickup",
        label: "[Hold E] Pick up ember",
        targetActorId: null,
        progressPct: 0,
      };
    }
  }
  return null;
}

/** Pure HUD projection from an authoritative snapshot + latest frame (5–10 Hz polling). */
export function buildHudModel(snapshot: RoomSnapshot, frame: GameFrame | null): HudModel {
  const localActorId = actorIdForColor(
    snapshot.players.find((player) => player.id === snapshot.you.playerId)?.color ?? "teal",
  );
  const reviveTicks = reviveTicksForSnapshot(snapshot);
  const team = buildTeam(snapshot, frame, reviveTicks);
  const local = team.find((row) => row.isYou);
  const localTuple = findTuple(frame, localActorId);
  const localStatus = local?.status ?? "up";
  const eliteEnemy = frame?.n.find((enemy) => enemy[1] === 5 || enemy[1] === 6);
  const bossEnemy = frame?.n.find((enemy) => enemy[1] === 7);
  const objective = buildObjective(snapshot, frame, localActorId, eliteEnemy, bossEnemy);
  const prompt = buildPrompt(frame, localActorId, localTuple, localStatus, objective, team);
  const localHp = local?.hp ?? 0;
  const localMaxHp = local?.maxHp ?? 1;
  const bleedoutPct = local ? clamp((local.bleedoutTicks / BLEEDOUT_TICKS) * 100, 0, 100) : 0;
  return {
    snapshotVersion: snapshot.v,
    frameTick: frame?.t ?? -1,
    subPhase: frame?.s ?? snapshot.roomMeta?.roomPhase ?? "intro",
    roomType: snapshot.roomMeta?.type ?? "attack",
    roomTitle: snapshot.roomMeta?.title ?? "Room",
    roomObjectiveText: snapshot.roomMeta?.objectiveText ?? "",
    seed: snapshot.run?.seed ?? "",
    objective,
    team,
    local,
    localActorId,
    prompt,
    downed:
      localStatus === "down" ? { bleedoutSeconds: local?.bleedoutSeconds ?? 0, bleedoutPct } : null,
    out: localStatus === "out",
    lowHp: localStatus === "up" && localMaxHp > 0 && localHp / localMaxHp <= 0.3,
    dashCooldownTicks: local?.dashCooldownTicks ?? 0,
    dashReady: (local?.dashCooldownTicks ?? 0) === 0,
  };
}

export function hudModelKey(snapshot: RoomSnapshot, frame: GameFrame | null): string {
  return `${String(snapshot.v)}:${String(frame?.e ?? -1)}:${String(frame?.t ?? -1)}:${frame?.s ?? ""}`;
}

/** Live-region announcement derived from meaningful HUD transitions. */
export function diffHudAnnouncement(previous: HudModel | null, next: HudModel): string | null {
  if (previous === null) return null;
  if (previous.subPhase === "active" && next.subPhase === "cleared") return "Room cleared.";
  if (previous.subPhase !== next.subPhase && next.subPhase === "failed") return "Room failed.";
  const prevStatus = previous.local?.status ?? "up";
  const nextStatus = next.local?.status ?? "up";
  if (prevStatus !== nextStatus) {
    if (nextStatus === "down") return "You are down.";
    if (nextStatus === "out") return "You are out until the next room.";
    if (nextStatus === "up" && prevStatus !== "up") return "You are back up.";
  }
  if (
    previous.objective.kind === "attack" &&
    next.objective.kind === "attack" &&
    previous.objective.wave !== next.objective.wave
  ) {
    return `Wave ${String(next.objective.wave)} of ${String(next.objective.wavesTotal)}.`;
  }
  if (
    previous.objective.kind === "defend" &&
    next.objective.kind === "defend" &&
    !previous.objective.critical &&
    next.objective.critical
  ) {
    return "Hearth critical!";
  }
  if (
    previous.objective.kind === "rune" &&
    next.objective.kind === "rune" &&
    previous.objective.activeIndex !== next.objective.activeIndex
  ) {
    return `Rune step ${String(Math.min(next.objective.activeIndex + 1, next.objective.total))} of ${String(next.objective.total)}.`;
  }
  if (
    previous.objective.kind === "ember" &&
    next.objective.kind === "ember" &&
    previous.objective.delivered !== next.objective.delivered
  ) {
    return `Ember delivered ${String(next.objective.delivered)} of ${String(next.objective.total)}.`;
  }
  return null;
}
