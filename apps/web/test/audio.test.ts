import { describe, expect, it, vi } from "vitest";
import { attachAudio, type GestureTarget } from "../src/audio/attach.js";
import { SynthAudio } from "../src/audio/synth.js";
import { createNetStore } from "../src/net/store.js";
import { createSettingsStore, DEFAULT_SETTINGS } from "../src/settings/settings.js";

interface FakeOscillator {
  type: string;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createFakeAudioContext() {
  const oscillators: FakeOscillator[] = [];
  let resumeCalls = 0;
  const context = {
    state: "suspended",
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {
      resumeCalls += 1;
    }),
    createOscillator: vi.fn(() => {
      const oscillator: FakeOscillator = {
        type: "sine",
        frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(oscillator);
      return oscillator;
    }),
    createGain: vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    })),
  };
  return {
    context: context as unknown as AudioContext,
    oscillators,
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    values,
  };
}

class FakeTarget implements GestureTarget {
  readonly listeners = new Map<string, Set<(event: Event) => void>>();
  addEventListener(type: string, listener: (event: Event) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  dispatch(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener({} as Event);
  }
}

describe("synth audio", () => {
  it("does not autoplay before unlock and plays recipes after a gesture", () => {
    const fake = createFakeAudioContext();
    const storage = fakeStorage();
    const audio = new SynthAudio({ storage, createContext: () => fake.context });
    audio.playEvent("beam");
    expect(fake.oscillators).toHaveLength(0);
    expect(audio.isUnlocked()).toBe(false);

    expect(audio.unlock()).toBe(true);
    expect(audio.isUnlocked()).toBe(true);
    expect(fake.resumeCalls).toBe(1);
    audio.playEvent("beam");
    expect(fake.oscillators.length).toBe(2);
    expect(fake.oscillators[0]?.stop).toHaveBeenCalled();
    audio.playEvent("hit");
    expect(fake.oscillators.length).toBe(3);
    audio.playEvent("unknown_event");
    expect(fake.oscillators.length).toBe(3);
  });

  it("persists mute and honors it for playback", () => {
    const fake = createFakeAudioContext();
    const storage = fakeStorage();
    const audio = new SynthAudio({ storage, createContext: () => fake.context });
    expect(audio.isMuted()).toBe(false);
    audio.unlock();
    audio.setMuted(true);
    expect(storage.values.get("grouperer.muted")).toBe("true");
    audio.playEvent("beam");
    expect(fake.oscillators).toHaveLength(0);

    const reloaded = new SynthAudio({ storage, createContext: () => fake.context });
    expect(reloaded.isMuted()).toBe(true);
    reloaded.setMuted(false);
    expect(storage.values.get("grouperer.muted")).toBe("false");
  });

  it("handles missing AudioContext support gracefully", () => {
    const audio = new SynthAudio({ storage: fakeStorage(), createContext: () => null });
    expect(audio.unlock()).toBe(false);
    expect(() => audio.playEvent("beam")).not.toThrow();
  });

  it("unlocks on the first gesture and plays store events", () => {
    const fake = createFakeAudioContext();
    const audio = new SynthAudio({ storage: fakeStorage(), createContext: () => fake.context });
    const store = createNetStore();
    const target = new FakeTarget();
    const detach = attachAudio(store, audio, target);
    store.pushEvents({ e: 0, t: 1, ev: [["beam", 1, 0, 0, 0, 1, 0, [], [], 0]] });
    expect(fake.oscillators).toHaveLength(0);

    target.dispatch("pointerdown");
    expect(audio.isUnlocked()).toBe(true);
    store.pushEvents({ e: 0, t: 2, ev: [["beam", 1, 0, 0, 0, 1, 0, [], [], 0]] });
    expect(fake.oscillators.length).toBe(2);
    detach();
    target.dispatch("keydown");
    expect(target.listeners.get("pointerdown")?.size ?? 0).toBe(0);
  });

  it("persists settings defaults and patches", () => {
    const storage = fakeStorage();
    const store = createSettingsStore(storage as unknown as Storage);
    expect(store.getState()).toEqual(DEFAULT_SETTINGS);
    store.set({ reducedMotion: true });
    expect(store.getState().reducedMotion).toBe(true);
    expect(store.getState().showDamageNumbers).toBe(true);
    const reloaded = createSettingsStore(storage as unknown as Storage);
    expect(reloaded.getState().reducedMotion).toBe(true);
    reloaded.reset();
    expect(reloaded.getState()).toEqual(DEFAULT_SETTINGS);
  });
});
