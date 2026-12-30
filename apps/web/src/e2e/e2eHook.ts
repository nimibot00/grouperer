import type { GameFrame, PlayerTuple, RoomSnapshot } from "@grouperer/protocol";
import { actorIdForColor } from "../lib/players.js";
import type { RawInputSample } from "../net/inputSampler.js";
import type { RoomSession } from "../net/roomSession.js";

export interface GroupererE2eApi {
  setAutoPlay(enabled: boolean): void;
  isAutoPlay(): boolean;
  getDebug(): unknown;
}

declare global {
  interface Window {
    __groupererE2E?: GroupererE2eApi;
  }
}

let autoPlayEnabled = false;
let activeSession: RoomSession | null = null;
let lastDebug: unknown = null;
let lastNavDebug: unknown = null;

const NEUTRAL: RawInputSample = {
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  fire: false,
  dash: false,
  interact: false,
};

const GRID_CELL = 0.5;
const PLAYER_CLEARANCE = 0.62;

interface Point {
  readonly x: number;
  readonly z: number;
}

interface Navigator {
  move(
    snapshot: RoomSnapshot,
    px: number,
    pz: number,
    tx: number,
    tz: number,
    standRadius: number,
    nowMs: number,
  ): Point;
}

function unit(dx: number, dz: number): Point | null {
  const len = Math.hypot(dx, dz);
  if (!Number.isFinite(len) || len <= 1e-6) return null;
  return { x: dx / len, z: dz / len };
}

function createNavigator(): Navigator {
  let path: Point[] = [];
  let pathKey = "";
  let plannedAt = 0;
  let pathIndex = 0;

  const walkable = (snapshot: RoomSnapshot, x: number, z: number): boolean => {
    const scene = snapshot.roomScene;
    if (scene === undefined) return true;
    if (Math.abs(x) > scene.halfW - 0.58 || Math.abs(z) > scene.halfD - 0.58) return false;
    for (const circle of scene.staticCircles) {
      if (Math.hypot(x - circle.x, z - circle.z) < circle.r + PLAYER_CLEARANCE) return false;
    }
    return true;
  };

  const cellOf = (snapshot: RoomSnapshot, x: number, z: number): { cx: number; cz: number } => {
    const scene = snapshot.roomScene;
    const halfW = scene?.halfW ?? 16;
    const halfD = scene?.halfD ?? 12;
    return {
      cx: Math.round((x + halfW) / GRID_CELL),
      cz: Math.round((z + halfD) / GRID_CELL),
    };
  };

  const centerOf = (snapshot: RoomSnapshot, cx: number, cz: number): Point => {
    const scene = snapshot.roomScene;
    const halfW = scene?.halfW ?? 16;
    const halfD = scene?.halfD ?? 12;
    return { x: cx * GRID_CELL - halfW, z: cz * GRID_CELL - halfD };
  };

  const plan = (snapshot: RoomSnapshot, px: number, pz: number, tx: number, tz: number): void => {
    const scene = snapshot.roomScene;
    const halfW = scene?.halfW ?? 16;
    const halfD = scene?.halfD ?? 12;
    const cols = Math.round((2 * halfW) / GRID_CELL) + 1;
    const rows = Math.round((2 * halfD) / GRID_CELL) + 1;
    const start = cellOf(snapshot, px, pz);
    const target = cellOf(snapshot, tx, tz);
    const toIndex = (cx: number, cz: number): number => cz * cols + cx;
    const inGrid = (cx: number, cz: number): boolean =>
      cx >= 0 && cx < cols && cz >= 0 && cz < rows;
    const prev = new Int32Array(cols * rows).fill(-1);
    const queue = new Int32Array(cols * rows);
    let head = 0;
    let tail = 0;
    // Start BFS from the player's own cell even if its center is slightly inside a collider's
    // clearance; the first step goes to a walkable neighbour cell.
    const startCell = start;
    let goalCell = target;
    if (
      !walkable(
        snapshot,
        centerOf(snapshot, target.cx, target.cz).x,
        centerOf(snapshot, target.cx, target.cz).z,
      )
    ) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (let radius = 1; radius <= 5; radius += 1) {
        for (let dz = -radius; dz <= radius; dz += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const cx = target.cx + dx;
            const cz = target.cz + dz;
            if (!inGrid(cx, cz)) continue;
            const center = centerOf(snapshot, cx, cz);
            if (!walkable(snapshot, center.x, center.z)) continue;
            const dist = Math.hypot(center.x - tx, center.z - tz);
            if (dist < bestDist) {
              bestDist = dist;
              goalCell = { cx, cz };
            }
          }
        }
        if (bestDist < Number.POSITIVE_INFINITY) break;
      }
    }
    const startIndex = toIndex(startCell.cx, startCell.cz);
    const goalIndex = toIndex(goalCell.cx, goalCell.cz);
    prev[startIndex] = startIndex;
    queue[tail] = startIndex;
    tail += 1;
    while (head < tail) {
      const current = queue[head] ?? 0;
      head += 1;
      if (current === goalIndex) break;
      const cx = current % cols;
      const cz = Math.floor(current / cols);
      const neighbors = [
        [cx + 1, cz],
        [cx - 1, cz],
        [cx, cz + 1],
        [cx, cz - 1],
      ] as const;
      for (const [nx, nz] of neighbors) {
        if (!inGrid(nx, nz)) continue;
        const nextIndex = toIndex(nx, nz);
        if (prev[nextIndex] !== -1) continue;
        const center = centerOf(snapshot, nx, nz);
        if (!walkable(snapshot, center.x, center.z)) continue;
        prev[nextIndex] = current;
        queue[tail] = nextIndex;
        tail += 1;
      }
    }
    if (prev[goalIndex] !== -1) {
      const reversed: Point[] = [];
      let cursor = goalIndex;
      let guard = 0;
      while (cursor !== startIndex && guard < cols * rows) {
        guard += 1;
        const cx = cursor % cols;
        const cz = Math.floor(cursor / cols);
        reversed.push(centerOf(snapshot, cx, cz));
        const parent = prev[cursor] ?? startIndex;
        cursor = parent;
      }
      reversed.reverse();
      reversed.push({ x: tx, z: tz });
      path = reversed;
      pathIndex = 0;
    } else {
      path = [{ x: tx, z: tz }];
      pathIndex = 0;
    }
  };

  return {
    move(snapshot, px, pz, tx, tz, standRadius, nowMs) {
      const directLen = Math.hypot(tx - px, tz - pz);
      if (directLen <= standRadius) return { x: 0, z: 0 };
      const targetKey = `${String(Math.round(tx * 2))},${String(Math.round(tz * 2))}`;
      const keyChanged = pathKey !== targetKey;
      if (keyChanged || path.length === 0 || nowMs - plannedAt > 450) {
        pathKey = targetKey;
        plannedAt = nowMs;
        pathIndex = 0;
        plan(snapshot, px, pz, tx, tz);
      }
      while (pathIndex < path.length - 1) {
        const waypoint = path[pathIndex];
        if (waypoint === undefined) break;
        if (Math.hypot(waypoint.x - px, waypoint.z - pz) <= 0.32) pathIndex += 1;
        else break;
      }
      const waypoint = path[pathIndex] ?? { x: tx, z: tz };
      const dir = unit(waypoint.x - px, waypoint.z - pz);
      lastNavDebug = {
        px: Math.round(px * 100) / 100,
        pz: Math.round(pz * 100) / 100,
        tx: Math.round(tx * 100) / 100,
        tz: Math.round(tz * 100) / 100,
        waypointX: Math.round(waypoint.x * 100) / 100,
        waypointZ: Math.round(waypoint.z * 100) / 100,
        pathIndex,
        pathLen: path.length,
        dir,
      };
      if (dir === null) return { x: 0, z: 0 };
      // Do not overshoot the final target.
      if (pathIndex === path.length - 1 && directLen <= standRadius + 0.2) {
        return { x: 0, z: 0 };
      }
      return dir;
    },
  };
}

function localTupleFor(snapshot: RoomSnapshot, frame: GameFrame): PlayerTuple | undefined {
  const localColor = snapshot.players.find((player) => player.id === snapshot.you.playerId)?.color;
  if (localColor === undefined) return undefined;
  const actorId = actorIdForColor(localColor);
  return frame.p.find((tuple) => tuple[0] === actorId);
}

function createAutoPilot(): (snapshot: RoomSnapshot, frame: GameFrame) => RawInputSample | null {
  const navigator = createNavigator();
  const decide = (snapshot: RoomSnapshot, frame: GameFrame): RawInputSample | null => {
    const tuple = localTupleFor(snapshot, frame);
    if (tuple === undefined) return null;
    const actorId = tuple[0];
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (tuple[7] !== 0) {
      if (tuple[7] === 1) {
        const ally = frame.p.find((other) => other[0] !== actorId && other[7] === 0);
        if (ally !== undefined) {
          const move = navigator.move(snapshot, tuple[1], tuple[2], ally[1], ally[2], 1.2, nowMs);
          return { ...NEUTRAL, moveX: move.x, moveY: move.z };
        }
      }
      return NEUTRAL;
    }
    const x = tuple[1];
    const z = tuple[2];
    const facingX = tuple[3] === 0 && tuple[4] === 0 ? 0 : tuple[3];
    const facingZ = tuple[3] === 0 && tuple[4] === 0 ? -1 : tuple[4];
    const objective = frame.o;

    // Carrying an ember prevents firing, so deliver it before fighting.
    if (objective.k === "ember") {
      const carried = objective.embers.find((ember) => ember[3] === actorId);
      if (carried !== undefined) {
        const socket = objective.sockets.find((candidate) => candidate[0] === carried[4]);
        if (socket === undefined) return NEUTRAL;
        const dist = Math.hypot(socket[1] - x, socket[2] - z);
        if (dist <= 1.4) return { ...NEUTRAL, interact: true };
        const move = navigator.move(snapshot, x, z, socket[1], socket[2], 1.2, nowMs);
        return { ...NEUTRAL, moveX: move.x, moveY: move.z };
      }
    }

    // 1. Kill the nearest live enemy.
    let target: GameFrame["n"][number] | null = null;
    let targetDist = Number.POSITIVE_INFINITY;
    for (const enemy of frame.n) {
      if (enemy[6] <= 0) continue;
      const d = Math.hypot(enemy[2] - x, enemy[3] - z);
      if (d < targetDist || (d === targetDist && target !== null && enemy[0] < target[0])) {
        target = enemy;
        targetDist = d;
      }
    }
    if (target !== null) {
      const aim = unit(target[2] - x, target[3] - z);
      let moveX = 0;
      let moveZ = 0;
      if (targetDist > 8) {
        const move = navigator.move(snapshot, x, z, target[2], target[3], 7, nowMs);
        moveX = move.x;
        moveZ = move.z;
      } else if (targetDist < 2.6) {
        const away = unit(x - target[2], z - target[3]);
        if (away !== null) {
          moveX = away.x;
          moveZ = away.z;
        }
      }
      return {
        ...NEUTRAL,
        moveX,
        moveY: moveZ,
        aimX: aim?.x ?? facingX,
        aimY: aim?.z ?? facingZ,
        fire: true,
      };
    }

    // 2. Objective navigation when no enemies are alive.
    if (objective.k === "rune") {
      const glyph = objective.seq[objective.activeIndex];
      if (glyph === undefined) return NEUTRAL;
      const pad = objective.pads.find((candidate) => candidate[2] === glyph);
      if (pad === undefined) return NEUTRAL;
      const move = navigator.move(snapshot, x, z, pad[0], pad[1], 0.25, nowMs);
      return { ...NEUTRAL, moveX: move.x, moveY: move.z };
    }
    if (objective.k === "ember") {
      let emberTarget: readonly [number, number, number, number, number, number, number] | null =
        null;
      let best = Number.POSITIVE_INFINITY;
      for (const ember of objective.embers) {
        if (ember[3] !== -1 || ember[5] > 0) continue;
        const d = Math.hypot(ember[1] - x, ember[2] - z);
        if (d < best) {
          best = d;
          emberTarget = ember;
        }
      }
      if (emberTarget === null) return NEUTRAL;
      if (best <= 1.0) return { ...NEUTRAL, interact: true };
      const move = navigator.move(snapshot, x, z, emberTarget[1], emberTarget[2], 0.8, nowMs);
      return { ...NEUTRAL, moveX: move.x, moveY: move.z };
    }
    if (objective.k === "defend") {
      const hx = objective.hearth[0];
      const hz = objective.hearth[1];
      const dist = Math.hypot(hx - x, hz - z);
      if (dist <= 1.8) return NEUTRAL;
      const move = navigator.move(snapshot, x, z, hx, hz, 1.6, nowMs);
      return { ...NEUTRAL, moveX: move.x, moveY: move.z };
    }
    return NEUTRAL;
  };
  return (snapshot, frame) => {
    const result = decide(snapshot, frame);
    const tuple = localTupleFor(snapshot, frame);
    lastDebug = {
      tick: frame.t,
      subPhase: frame.s,
      objectiveKind: frame.o.k,
      actorId: tuple?.[0] ?? null,
      x: tuple?.[1] ?? null,
      z: tuple?.[2] ?? null,
      carrying: tuple !== undefined && (tuple[8] & 8) !== 0,
      raw: result,
      nav: lastNavDebug,
    };
    return result;
  };
}

function applyAutoPilot(): void {
  if (activeSession === null) return;
  activeSession.setAutopilot(autoPlayEnabled ? createAutoPilot() : null);
}

export function attachE2eHook(session: RoomSession): () => void {
  activeSession = session;
  window.__groupererE2E = {
    setAutoPlay(enabled: boolean): void {
      autoPlayEnabled = enabled;
      applyAutoPilot();
    },
    isAutoPlay(): boolean {
      return autoPlayEnabled;
    },
    getDebug(): unknown {
      return lastDebug;
    },
  };
  applyAutoPilot();
  return () => {
    session.setAutopilot(null);
    if (activeSession === session) activeSession = null;
  };
}
