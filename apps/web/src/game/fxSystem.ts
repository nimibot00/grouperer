import type { GameEvents, GameEventTuple } from "@grouperer/protocol";

export const FX_POOL_CAPACITY = {
  rings: 24,
  lines: 12,
  beams: 16,
  particles: 128,
  popups: 16,
  dashTrails: 16,
} as const;

export type RingKind =
  | "slam"
  | "stomp"
  | "shockwave"
  | "spawn"
  | "roller"
  | "impact"
  | "revive"
  | "boss_phase"
  | "boss_death";

export interface RingEffect {
  active: boolean;
  kind: RingKind;
  bornMs: number;
  ttlMs: number;
  x: number;
  z: number;
  radius: number;
  startRadius: number;
  endRadius: number;
  color: string;
}

export interface LineTelegraph {
  active: boolean;
  bornMs: number;
  ttlMs: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  width: number;
}

export interface BeamEffect {
  active: boolean;
  bornMs: number;
  ttlMs: number;
  fromX: number;
  fromZ: number;
  toX: number;
  toZ: number;
  ally: boolean;
  blocked: boolean;
}

export interface Particle {
  active: boolean;
  bornMs: number;
  ttlMs: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  color: string;
  size: number;
}

export interface CombatPopup {
  active: boolean;
  bornMs: number;
  ttlMs: number;
  text: string;
  x: number;
  z: number;
  color: string;
}

export interface DashTrail {
  active: boolean;
  bornMs: number;
  ttlMs: number;
  x: number;
  z: number;
}

export interface FxOptions {
  readonly reducedMotion?: boolean;
  readonly showDamageNumbers?: boolean;
}

function ringSlot(): RingEffect {
  return {
    active: false,
    kind: "impact",
    bornMs: 0,
    ttlMs: 0,
    x: 0,
    z: 0,
    radius: 1,
    startRadius: 1,
    endRadius: 1,
    color: "#ffd27a",
  };
}

function particleSlot(): Particle {
  return {
    active: false,
    bornMs: 0,
    ttlMs: 0,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    color: "#ffd27a",
    size: 1,
  };
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isTuple(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function tickDurationMs(endTick: unknown, batchTick: number): number {
  const end = num(endTick, batchTick + 8);
  return clamp((end - batchTick) * 50, 100, 2500);
}

/**
 * Event-driven pooled visual FX state (telegraphs, beams, particles, popups, trails, shake).
 * Updated and rendered from refs inside useFrame with no per-frame allocations.
 */
export class FxSystem {
  readonly rings: RingEffect[];
  readonly lines: LineTelegraph[];
  readonly beams: BeamEffect[];
  readonly particles: Particle[];
  readonly popups: CombatPopup[];
  readonly dashTrails: DashTrail[];
  shake = 0;
  private reducedMotion: boolean;
  private showDamageNumbers: boolean;
  private ringCursor = 0;
  private lineCursor = 0;
  private beamCursor = 0;
  private particleCursor = 0;
  private popupCursor = 0;
  private trailCursor = 0;
  private particleSeed = 1;
  private lastUpdateMs: number | null = null;

  constructor(options: FxOptions = {}) {
    this.reducedMotion = options.reducedMotion === true;
    this.showDamageNumbers = options.showDamageNumbers !== false;
    this.rings = Array.from({ length: FX_POOL_CAPACITY.rings }, ringSlot);
    this.lines = Array.from({ length: FX_POOL_CAPACITY.lines }, () => ({
      active: false,
      bornMs: 0,
      ttlMs: 0,
      fromX: 0,
      fromZ: 0,
      toX: 0,
      toZ: 0,
      width: 0.6,
    }));
    this.beams = Array.from({ length: FX_POOL_CAPACITY.beams }, () => ({
      active: false,
      bornMs: 0,
      ttlMs: 0,
      fromX: 0,
      fromZ: 0,
      toX: 0,
      toZ: 0,
      ally: false,
      blocked: false,
    }));
    this.particles = Array.from({ length: FX_POOL_CAPACITY.particles }, particleSlot);
    this.popups = Array.from({ length: FX_POOL_CAPACITY.popups }, () => ({
      active: false,
      bornMs: 0,
      ttlMs: 0,
      text: "",
      x: 0,
      z: 0,
      color: "#ffffff",
    }));
    this.dashTrails = Array.from({ length: FX_POOL_CAPACITY.dashTrails }, () => ({
      active: false,
      bornMs: 0,
      ttlMs: 0,
      x: 0,
      z: 0,
    }));
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) this.shake = 0;
  }

  setShowDamageNumbers(show: boolean): void {
    this.showDamageNumbers = show;
  }

  isReducedMotion(): boolean {
    return this.reducedMotion;
  }

  handleEvents(batch: GameEvents, nowMs: number): void {
    for (const tuple of batch.ev) {
      this.handleTuple(tuple, batch.t, nowMs);
    }
  }

  handleTuple(tuple: GameEventTuple, batchTick: number, nowMs: number): void {
    const code = tuple[0];
    const a = tuple as readonly unknown[];
    switch (code) {
      case "beam": {
        const fromX = num(a[3]);
        const fromZ = num(a[4]);
        const toX = num(a[5]);
        const toZ = num(a[6]);
        const ally = Array.isArray(a[8]) && a[8].length > 0;
        this.spawnBeam(nowMs, fromX, fromZ, toX, toZ, ally, a[9] === 1);
        this.spawnParticles(
          nowMs,
          toX,
          toZ,
          ally ? 4 : 6,
          ally ? "#ff7a6b" : "#ffd27a",
          2.4,
          0.7,
          260,
        );
        if (Array.isArray(a[7])) {
          for (const hit of a[7]) {
            if (!isTuple(hit)) continue;
            this.spawnParticles(nowMs, num(hit[1]), num(hit[2]), 3, "#fff3b0", 1.8, 0.8, 220);
          }
        }
        break;
      }
      case "hit": {
        const damage = num(a[3]);
        const ally = a[4] === 1;
        const x = num(a[5]);
        const z = num(a[6]);
        this.spawnParticles(nowMs, x, z, ally ? 4 : 6, ally ? "#ff7a6b" : "#ffffff", 2.2, 0.8, 240);
        this.addShake(ally ? 0.05 : 0.08);
        if (this.showDamageNumbers && damage > 0) {
          this.spawnPopup(
            nowMs,
            `-${String(Math.round(damage))}`,
            x,
            z,
            ally ? "#ff7a6b" : "#ffffff",
          );
        }
        break;
      }
      case "kill": {
        this.spawnParticles(nowMs, num(a[3]), num(a[4]), 10, "#ffe6a3", 3.2, 0.8, 380);
        this.addShake(0.05);
        break;
      }
      case "shove": {
        const damage = num(a[3]);
        const launched = a[5] === 1;
        const x = num(a[6]);
        const z = num(a[7]);
        this.spawnParticles(nowMs, x, z, launched ? 8 : 5, "#ffd27a", 2.8, 0.6, 280);
        this.addShake(launched ? 0.14 : 0.09);
        this.spawnPopup(nowMs, launched ? "LAUNCH!" : "SHOVE!", x, z, "#ffd27a");
        if (this.showDamageNumbers && damage > 0) {
          this.spawnPopup(nowMs, `-${String(Math.round(damage))}`, x, z + 0.25, "#ffe6a3");
        }
        break;
      }
      case "pinball_hit": {
        const damage = num(a[4]);
        const x = num(a[5]);
        const z = num(a[6]);
        this.spawnParticles(nowMs, x, z, 7, "#ffb347", 3, 0.7, 300);
        this.addShake(0.13);
        this.spawnPopup(nowMs, "PINBALL!", x, z, "#ffb347");
        if (this.showDamageNumbers && damage > 0) {
          this.spawnPopup(nowMs, `-${String(Math.round(damage))}`, x, z + 0.25, "#ffffff");
        }
        break;
      }
      case "bonk": {
        const x = num(a[3]);
        const z = num(a[4]);
        this.spawnPopup(nowMs, "BONK!", x, z, "#f6c453");
        this.spawnParticles(nowMs, x, z, 4, "#f6c453", 1.8, 0.9, 220);
        this.addShake(0.06);
        break;
      }
      case "wall_bonk": {
        this.addShake(0.05);
        break;
      }
      case "dash": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnDashTrail(nowMs, x, z);
        this.spawnParticles(nowMs, x, z, 3, "#4fd1c5", 1.4, 0.6, 200);
        break;
      }
      case "downed": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnPopup(nowMs, "DOWN!", x, z, "#ff6b6b");
        this.addShake(0.2);
        break;
      }
      case "out": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnPopup(nowMs, "OUT", x, z, "#94a3b8");
        break;
      }
      case "revive_complete": {
        const x = num(a[3]);
        const z = num(a[4]);
        this.spawnPopup(nowMs, "REVIVED!", x, z, "#4fd1c5");
        this.spawnRing(nowMs, "revive", x, z, 1.4, 450, "#4fd1c5");
        this.spawnParticles(nowMs, x, z, 8, "#4fd1c5", 2.2, 0.8, 400);
        break;
      }
      case "slam_telegraph": {
        const x = num(a[2]);
        const z = num(a[3]);
        const radius = Math.max(0.5, num(a[4], 2));
        this.spawnRing(nowMs, "slam", x, z, radius, tickDurationMs(a[5], batchTick), "#ff8a5b");
        break;
      }
      case "slam_impact": {
        const x = num(a[2]);
        const z = num(a[3]);
        const radius = Math.max(0.5, num(a[4], 2));
        this.spawnRing(nowMs, "impact", x, z, radius, 320, "#ff8a5b");
        this.spawnParticles(nowMs, x, z, 12, "#ff8a5b", 3.4, 0.4, 380);
        this.addShake(a[6] === 1 ? 0.5 : 0.32);
        break;
      }
      case "charge_telegraph": {
        this.spawnLine(
          nowMs,
          num(a[1]),
          num(a[2]),
          num(a[3]),
          num(a[4]),
          Math.max(0.3, num(a[5], 0.8)),
          700,
        );
        break;
      }
      case "charge_impact": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnParticles(nowMs, x, z, 10, "#ffb347", 3.2, 0.5, 340);
        this.addShake(0.22);
        break;
      }
      case "charge_stun": {
        this.spawnPopup(nowMs, "STUNNED", num(a[2]), num(a[3]), "#f6c453");
        break;
      }
      case "roller_ring": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnRing(nowMs, "roller", x, z, 2.6, 500, "#f6c453");
        this.spawnParticles(nowMs, x, z, 8, "#e0a84f", 2.8, 0.7, 340);
        break;
      }
      case "boss_stomp_telegraph": {
        this.spawnRing(
          nowMs,
          "stomp",
          num(a[2]),
          num(a[3]),
          Math.max(0.8, num(a[4], 3)),
          tickDurationMs(a[5], batchTick),
          "#ff6b6b",
        );
        break;
      }
      case "boss_stomp_impact": {
        const x = num(a[2]);
        const z = num(a[3]);
        const radius = Math.max(0.8, num(a[4], 3));
        this.spawnRing(nowMs, "impact", x, z, radius, 420, "#ff6b6b");
        this.spawnParticles(nowMs, x, z, 16, "#ff6b6b", 4, 0.4, 420);
        this.addShake(0.5);
        break;
      }
      case "boss_shockwave_telegraph": {
        const startRadius = Math.max(0.3, num(a[4], 1));
        const endRadius = Math.max(startRadius, num(a[5], 5));
        this.spawnRing(
          nowMs,
          "shockwave",
          num(a[2]),
          num(a[3]),
          endRadius,
          tickDurationMs(a[6], batchTick),
          "#b794f4",
          startRadius,
          endRadius,
        );
        break;
      }
      case "boss_shockwave_tick": {
        this.spawnRing(
          nowMs,
          "impact",
          num(a[2]),
          num(a[3]),
          Math.max(0.5, num(a[4], 2)),
          220,
          "#b794f4",
        );
        this.addShake(0.14);
        break;
      }
      case "boss_volley": {
        const count = clamp(num(a[4], 1), 1, 5);
        for (let i = 0; i < count; i += 1) {
          this.spawnParticles(nowMs, num(a[5]), num(a[6]), 2, "#c46be8", 2, 0.6, 280);
        }
        break;
      }
      case "boss_summon": {
        this.spawnRing(
          nowMs,
          "spawn",
          num(a[3]),
          num(a[4]),
          1.1,
          tickDurationMs(a[7], batchTick),
          "#b794f4",
        );
        break;
      }
      case "boss_phase": {
        const x = num(a[3]);
        const z = num(a[4]);
        this.spawnRing(nowMs, "boss_phase", x, z, 4, 520, "#b794f4");
        this.spawnParticles(nowMs, x, z, 18, "#b794f4", 4.2, 0.5, 480);
        this.addShake(0.35);
        break;
      }
      case "boss_death": {
        const x = num(a[2]);
        const z = num(a[3]);
        this.spawnRing(nowMs, "boss_death", x, z, 5.5, 700, "#ffd27a");
        this.spawnParticles(nowMs, x, z, 24, "#ffd27a", 4.8, 0.5, 620);
        this.addShake(0.6);
        break;
      }
      case "spawn_telegraph": {
        this.spawnRing(
          nowMs,
          "spawn",
          num(a[2]),
          num(a[3]),
          0.9,
          tickDurationMs(a[4], batchTick),
          "#4fd1c5",
        );
        break;
      }
      case "spawn": {
        this.spawnParticles(nowMs, num(a[3]), num(a[4]), 6, "#4fd1c5", 2, 0.5, 300);
        break;
      }
      case "orb_hit_player": {
        const damage = num(a[4]);
        const x = num(a[5]);
        const z = num(a[6]);
        this.spawnParticles(nowMs, x, z, 6, "#8fd05e", 2.4, 0.8, 260);
        this.addShake(0.12);
        if (this.showDamageNumbers && damage > 0) {
          this.spawnPopup(nowMs, `-${String(Math.round(damage))}`, x, z, "#ff7a6b");
        }
        break;
      }
      case "orb_blocked": {
        const x = num(a[4]);
        const z = num(a[5]);
        this.spawnPopup(nowMs, "BLOCK", x, z, "#9fb6d6");
        this.spawnParticles(nowMs, x, z, 4, "#9fb6d6", 1.8, 0.8, 220);
        break;
      }
      case "orb_hit_hearth": {
        const damage = num(a[3]);
        const x = num(a[4]);
        const z = num(a[5]);
        this.spawnParticles(nowMs, x, z, 6, "#ff8a5b", 2.2, 0.8, 300);
        this.addShake(0.16);
        if (this.showDamageNumbers && damage > 0) {
          this.spawnPopup(nowMs, `-${String(Math.round(damage))}`, x, z, "#ff8a5b");
        }
        break;
      }
      case "orb_hit_world": {
        this.spawnParticles(nowMs, num(a[3]), num(a[4]), 3, "#cbd5e1", 1.4, 0.6, 180);
        break;
      }
      case "hearth_damage": {
        const amount = num(a[1]);
        const x = num(a[3]);
        const z = num(a[4]);
        this.spawnParticles(nowMs, x, z, 10, "#ff8a5b", 2.8, 0.6, 360);
        this.addShake(0.24);
        this.spawnPopup(nowMs, `HEARTH -${String(Math.round(amount))}`, x, z, "#ff8a5b");
        break;
      }
      case "ember_pickup": {
        this.spawnParticles(nowMs, num(a[3]), num(a[4]), 5, "#ffb347", 1.8, 0.7, 280);
        break;
      }
      case "ember_deposit": {
        this.spawnParticles(nowMs, num(a[4]), num(a[5]), 8, "#ffd27a", 2.2, 0.7, 320);
        break;
      }
      case "rune_solved": {
        this.spawnRing(nowMs, "revive", 0, 0, 2.2, 500, "#b794f4");
        break;
      }
      case "room_clear": {
        this.spawnRing(nowMs, "revive", 0, 0, 3, 600, "#ffd27a");
        break;
      }
      default:
        break;
    }
  }

  spawnRing(
    nowMs: number,
    kind: RingKind,
    x: number,
    z: number,
    radius: number,
    ttlMs: number,
    color: string,
    startRadius = radius,
    endRadius = radius,
  ): void {
    const index = this.ringCursor % FX_POOL_CAPACITY.rings;
    this.ringCursor += 1;
    const slot = this.rings[index];
    if (slot === undefined) return;
    slot.active = true;
    slot.kind = kind;
    slot.bornMs = nowMs;
    slot.ttlMs = Math.max(50, ttlMs);
    slot.x = x;
    slot.z = z;
    slot.radius = Math.max(0.1, radius);
    slot.startRadius = Math.max(0.05, startRadius);
    slot.endRadius = Math.max(startRadius, endRadius);
    slot.color = color;
  }

  spawnLine(
    nowMs: number,
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    width: number,
    ttlMs: number,
  ): void {
    const index = this.lineCursor % FX_POOL_CAPACITY.lines;
    this.lineCursor += 1;
    const slot = this.lines[index];
    if (slot === undefined) return;
    slot.active = true;
    slot.bornMs = nowMs;
    slot.ttlMs = Math.max(50, ttlMs);
    slot.fromX = fromX;
    slot.fromZ = fromZ;
    slot.toX = toX;
    slot.toZ = toZ;
    slot.width = width;
  }

  spawnBeam(
    nowMs: number,
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    ally: boolean,
    blocked: boolean,
  ): void {
    const index = this.beamCursor % FX_POOL_CAPACITY.beams;
    this.beamCursor += 1;
    const slot = this.beams[index];
    if (slot === undefined) return;
    slot.active = true;
    slot.bornMs = nowMs;
    slot.ttlMs = 130;
    slot.fromX = fromX;
    slot.fromZ = fromZ;
    slot.toX = toX;
    slot.toZ = toZ;
    slot.ally = ally;
    slot.blocked = blocked;
  }

  spawnParticles(
    nowMs: number,
    x: number,
    z: number,
    count: number,
    color: string,
    speed: number,
    baseY: number,
    ttlMs: number,
  ): void {
    const heavyCount = Math.max(0, Math.round(count));
    const actualCount = this.reducedMotion ? Math.min(1, Math.ceil(heavyCount / 8)) : heavyCount;
    for (let i = 0; i < actualCount; i += 1) {
      const index = this.particleCursor % FX_POOL_CAPACITY.particles;
      this.particleCursor += 1;
      const particle = this.particles[index];
      if (particle === undefined) continue;
      const seed = this.particleSeed;
      this.particleSeed += 1;
      const angle = (seed % 17) * 2.399 + i * 0.9;
      const speedScale = 0.55 + ((seed % 7) / 7) * 0.65;
      particle.active = true;
      particle.bornMs = nowMs;
      particle.ttlMs = ttlMs;
      particle.x = x;
      particle.y = baseY;
      particle.z = z;
      particle.vx = Math.cos(angle) * speed * speedScale;
      particle.vy = 1.4 + ((seed % 5) / 5) * 2.2;
      particle.vz = Math.sin(angle) * speed * speedScale;
      particle.color = color;
      particle.size = 0.75 + ((seed % 4) / 4) * 0.7;
    }
  }

  spawnPopup(nowMs: number, text: string, x: number, z: number, color: string): void {
    const index = this.popupCursor % FX_POOL_CAPACITY.popups;
    this.popupCursor += 1;
    const slot = this.popups[index];
    if (slot === undefined) return;
    slot.active = true;
    slot.bornMs = nowMs;
    slot.ttlMs = 780;
    slot.text = text;
    slot.x = x;
    slot.z = z;
    slot.color = color;
  }

  spawnDashTrail(nowMs: number, x: number, z: number): void {
    const index = this.trailCursor % FX_POOL_CAPACITY.dashTrails;
    this.trailCursor += 1;
    const slot = this.dashTrails[index];
    if (slot === undefined) return;
    slot.active = true;
    slot.bornMs = nowMs;
    slot.ttlMs = 260;
    slot.x = x;
    slot.z = z;
  }

  addShake(amount: number): void {
    if (this.reducedMotion) return;
    this.shake = Math.min(1.5, Math.max(this.shake, amount));
  }

  update(nowMs: number): void {
    const previous = this.lastUpdateMs;
    const dtSeconds = previous === null ? 0 : clamp((nowMs - previous) / 1000, 0, 0.25);
    this.lastUpdateMs = nowMs;
    this.shake *= Math.exp(-dtSeconds / 0.12);
    if (this.shake < 0.01) this.shake = 0;

    for (const ring of this.rings) {
      if (ring.active && nowMs - ring.bornMs > ring.ttlMs) ring.active = false;
    }
    for (const line of this.lines) {
      if (line.active && nowMs - line.bornMs > line.ttlMs) line.active = false;
    }
    for (const beam of this.beams) {
      if (beam.active && nowMs - beam.bornMs > beam.ttlMs) beam.active = false;
    }
    for (const popup of this.popups) {
      if (popup.active && nowMs - popup.bornMs > popup.ttlMs) popup.active = false;
    }
    for (const trail of this.dashTrails) {
      if (trail.active && nowMs - trail.bornMs > trail.ttlMs) trail.active = false;
    }
    for (const particle of this.particles) {
      if (!particle.active) continue;
      if (nowMs - particle.bornMs > particle.ttlMs) {
        particle.active = false;
        continue;
      }
      if (dtSeconds > 0) {
        particle.x += particle.vx * dtSeconds;
        particle.y += particle.vy * dtSeconds;
        particle.z += particle.vz * dtSeconds;
        particle.vy -= 7.5 * dtSeconds;
        if (particle.y < 0.05) {
          particle.y = 0.05;
          particle.vy = Math.abs(particle.vy) * 0.35;
        }
      }
    }
  }

  activeParticleCount(): number {
    let count = 0;
    for (const particle of this.particles) if (particle.active) count += 1;
    return count;
  }

  activePopupTexts(): string[] {
    const texts: string[] = [];
    for (const popup of this.popups) if (popup.active) texts.push(popup.text);
    return texts;
  }
}

export const RING_COLOR_HINT: Readonly<Record<RingKind, string>> = {
  slam: "#ff8a5b",
  stomp: "#ff6b6b",
  shockwave: "#b794f4",
  spawn: "#4fd1c5",
  roller: "#f6c453",
  impact: "#ffb347",
  revive: "#4fd1c5",
  boss_phase: "#b794f4",
  boss_death: "#ffd27a",
};
