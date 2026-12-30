export interface ToneRecipe {
  readonly freq: number;
  readonly endFreq?: number;
  readonly durationMs: number;
  readonly type: OscillatorType;
  readonly gain: number;
  readonly delayMs?: number;
}

const RECIPES: Readonly<Record<string, readonly ToneRecipe[]>> = {
  beam: [
    { freq: 1200, endFreq: 420, durationMs: 80, type: "sawtooth", gain: 0.06 },
    { freq: 640, endFreq: 280, durationMs: 60, type: "square", gain: 0.025 },
  ],
  hit: [{ freq: 260, endFreq: 180, durationMs: 45, type: "square", gain: 0.05 }],
  kill: [{ freq: 440, endFreq: 720, durationMs: 110, type: "triangle", gain: 0.07 }],
  shove: [{ freq: 180, endFreq: 90, durationMs: 90, type: "sawtooth", gain: 0.08 }],
  launch: [{ freq: 200, endFreq: 520, durationMs: 130, type: "triangle", gain: 0.07 }],
  pinball_hit: [{ freq: 520, endFreq: 240, durationMs: 70, type: "square", gain: 0.07 }],
  bonk: [{ freq: 330, endFreq: 165, durationMs: 80, type: "triangle", gain: 0.08 }],
  wall_bonk: [{ freq: 140, endFreq: 80, durationMs: 70, type: "square", gain: 0.06 }],
  dash: [{ freq: 300, endFreq: 700, durationMs: 90, type: "sine", gain: 0.05 }],
  downed: [{ freq: 320, endFreq: 90, durationMs: 280, type: "sawtooth", gain: 0.09 }],
  out: [{ freq: 180, endFreq: 50, durationMs: 320, type: "triangle", gain: 0.08 }],
  revive_complete: [
    { freq: 440, durationMs: 100, type: "sine", gain: 0.07 },
    { freq: 660, durationMs: 150, type: "sine", gain: 0.07, delayMs: 80 },
  ],
  room_clear: [
    { freq: 392, durationMs: 130, type: "triangle", gain: 0.07 },
    { freq: 494, durationMs: 130, type: "triangle", gain: 0.07, delayMs: 90 },
    { freq: 587, durationMs: 220, type: "triangle", gain: 0.08, delayMs: 180 },
  ],
  room_failed: [
    { freq: 330, endFreq: 180, durationMs: 260, type: "sawtooth", gain: 0.08 },
    { freq: 220, endFreq: 110, durationMs: 320, type: "sawtooth", gain: 0.07, delayMs: 160 },
  ],
  hearth_damage: [{ freq: 110, endFreq: 60, durationMs: 180, type: "sawtooth", gain: 0.1 }],
  orb_spawn: [{ freq: 520, endFreq: 700, durationMs: 60, type: "sine", gain: 0.035 }],
  orb_hit_player: [{ freq: 220, endFreq: 140, durationMs: 80, type: "square", gain: 0.07 }],
  orb_blocked: [{ freq: 700, endFreq: 500, durationMs: 60, type: "sine", gain: 0.045 }],
  orb_hit_hearth: [{ freq: 160, endFreq: 90, durationMs: 120, type: "sawtooth", gain: 0.08 }],
  orb_hit_world: [{ freq: 180, endFreq: 120, durationMs: 50, type: "square", gain: 0.03 }],
  wave_start: [{ freq: 220, endFreq: 330, durationMs: 260, type: "triangle", gain: 0.07 }],
  slam_telegraph: [{ freq: 180, endFreq: 220, durationMs: 140, type: "sawtooth", gain: 0.05 }],
  slam_impact: [{ freq: 90, endFreq: 45, durationMs: 200, type: "sawtooth", gain: 0.12 }],
  charge_telegraph: [{ freq: 240, endFreq: 300, durationMs: 140, type: "square", gain: 0.045 }],
  charge_impact: [{ freq: 120, endFreq: 60, durationMs: 160, type: "sawtooth", gain: 0.1 }],
  boss_stomp_telegraph: [
    { freq: 120, endFreq: 160, durationMs: 170, type: "sawtooth", gain: 0.06 },
  ],
  boss_stomp_impact: [{ freq: 70, endFreq: 35, durationMs: 280, type: "sawtooth", gain: 0.14 }],
  boss_shockwave_telegraph: [
    { freq: 150, endFreq: 420, durationMs: 420, type: "sine", gain: 0.06 },
  ],
  boss_shockwave_tick: [{ freq: 300, endFreq: 160, durationMs: 90, type: "sawtooth", gain: 0.06 }],
  boss_volley: [{ freq: 500, endFreq: 300, durationMs: 140, type: "square", gain: 0.05 }],
  boss_summon: [{ freq: 180, endFreq: 360, durationMs: 260, type: "triangle", gain: 0.06 }],
  boss_phase: [{ freq: 100, endFreq: 240, durationMs: 360, type: "sawtooth", gain: 0.11 }],
  boss_death: [{ freq: 200, endFreq: 40, durationMs: 520, type: "sawtooth", gain: 0.13 }],
  rune_pad_complete: [{ freq: 560, durationMs: 80, type: "sine", gain: 0.06 }],
  rune_error: [{ freq: 170, endFreq: 130, durationMs: 120, type: "square", gain: 0.06 }],
  rune_solved: [
    { freq: 660, durationMs: 120, type: "sine", gain: 0.07 },
    { freq: 880, durationMs: 180, type: "sine", gain: 0.07, delayMs: 100 },
  ],
  ember_pickup: [{ freq: 420, endFreq: 620, durationMs: 90, type: "sine", gain: 0.045 }],
  ember_deposit: [{ freq: 520, endFreq: 780, durationMs: 160, type: "sine", gain: 0.07 }],
  ember_drop: [{ freq: 300, endFreq: 160, durationMs: 110, type: "square", gain: 0.05 }],
  ember_roll: [{ freq: 220, endFreq: 180, durationMs: 100, type: "square", gain: 0.035 }],
  ember_wrong_socket: [{ freq: 180, endFreq: 120, durationMs: 150, type: "sawtooth", gain: 0.06 }],
  boon_acquired: [{ freq: 523, endFreq: 784, durationMs: 240, type: "sine", gain: 0.07 }],
};

const MUTE_KEY = "grouperer.muted";

export interface SynthAudioOptions {
  readonly storage?: Pick<Storage, "getItem" | "setItem"> | null;
  readonly createContext?: () => AudioContext | null;
}

function defaultCreateContext(): AudioContext | null {
  try {
    if (typeof window === "undefined") return null;
    const Ctor = (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (Ctor === undefined) return null;
    return new Ctor();
  } catch {
    return null;
  }
}

function defaultStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof window === "undefined" || !("localStorage" in window)) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Zero-asset Web Audio synth: unlocks on gesture, honors persisted mute, no autoplay errors. */
export class SynthAudio {
  private readonly storage: Pick<Storage, "getItem" | "setItem"> | null;
  private readonly createContext: () => AudioContext | null;
  private context: AudioContext | null = null;
  private unlocked = false;
  private muted: boolean;

  constructor(options: SynthAudioOptions = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.createContext = options.createContext ?? defaultCreateContext;
    try {
      this.muted = this.storage?.getItem(MUTE_KEY) === "true";
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    try {
      this.storage?.setItem(MUTE_KEY, muted ? "true" : "false");
    } catch {
      // Ignore storage failures; mute still applies this session.
    }
  }

  unlock(): boolean {
    if (this.unlocked) return this.context !== null;
    if (this.context === null) this.context = this.createContext();
    if (this.context === null) return false;
    try {
      if (this.context.state === "suspended") {
        void this.context.resume().catch(() => {});
      }
    } catch {
      // A failed resume simply means no sound until the next gesture.
    }
    this.unlocked = true;
    return true;
  }

  playEvent(code: string): void {
    if (this.muted || !this.unlocked || this.context === null) return;
    const recipe = RECIPES[code];
    if (recipe === undefined) return;
    let now = 0;
    try {
      now = this.context.currentTime;
    } catch {
      return;
    }
    for (const tone of recipe) {
      this.playTone(now, tone);
    }
  }

  private playTone(startTime: number, tone: ToneRecipe): void {
    const context = this.context;
    if (context === null) return;
    try {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      if (oscillator === undefined || gain === undefined) return;
      const start = startTime + (tone.delayMs ?? 0) / 1000;
      const duration = Math.max(0.01, tone.durationMs / 1000);
      oscillator.type = tone.type;
      oscillator.frequency.setValueAtTime(Math.max(20, tone.freq), start);
      if (tone.endFreq !== undefined) {
        oscillator.frequency.exponentialRampToValueAtTime(
          Math.max(20, tone.endFreq),
          start + duration,
        );
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(
        Math.max(0.0001, tone.gain),
        start + Math.min(0.02, duration),
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    } catch {
      // Audio is best-effort; never break gameplay on a browser audio quirk.
    }
  }
}

export const synthAudio = new SynthAudio();
