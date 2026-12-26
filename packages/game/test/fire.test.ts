import { DT } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import { fireIntervalForHotHands, stepFireCooldown } from "../src/index.js";

function shotTicks(tier: number, maxTicks = 600): number[] {
  const interval = fireIntervalForHotHands(tier);
  let cooldown = 0;
  const shots: number[] = [];
  for (let tick = 0; tick < maxTicks && shots.length < 100; tick += 1) {
    const result = stepFireCooldown({ cooldown, canFire: true, fire: true, interval });
    cooldown = result.cooldown;
    if (result.fires) shots.push(tick);
  }
  return shots;
}

describe("fireIntervalForHotHands", () => {
  it("matches the C4 intervals", () => {
    expect(fireIntervalForHotHands(0)).toBeCloseTo(0.3, 12);
    expect(fireIntervalForHotHands(1)).toBeCloseTo(0.2679, 4);
    expect(fireIntervalForHotHands(2)).toBeCloseTo(0.2419, 4);
    expect(fireIntervalForHotHands(3)).toBeCloseTo(0.2206, 4);
  });
});

describe("stepFireCooldown", () => {
  it("fires base tier exactly every 6 ticks (0.30 s)", () => {
    const interval = fireIntervalForHotHands(0);
    let cooldown = 0;
    for (let tick = 0; tick < 60; tick += 1) {
      const result = stepFireCooldown({ cooldown, canFire: true, fire: true, interval });
      cooldown = result.cooldown;
      expect(result.fires).toBe(tick % 6 === 0);
    }
  });

  it("locks the 100-shot sequences and long-run cadence for tiers 0-3", () => {
    const expected: ReadonlyArray<{
      tier: number;
      avgTicks: number;
      firstTenDeltas: readonly number[];
    }> = [
      { tier: 0, avgTicks: 6, firstTenDeltas: [6, 6, 6, 6, 6, 6, 6, 6, 6, 6] },
      { tier: 1, avgTicks: 5.3636, firstTenDeltas: [6, 5, 6, 5, 5, 6, 5, 5, 6, 5] },
      { tier: 2, avgTicks: 4.8485, firstTenDeltas: [5, 5, 5, 5, 5, 5, 4, 5, 5, 5] },
      { tier: 3, avgTicks: 4.4141, firstTenDeltas: [5, 4, 5, 4, 5, 4, 4, 5, 4, 5] },
    ];
    for (const row of expected) {
      const shots = shotTicks(row.tier);
      expect(shots).toHaveLength(100);
      expect(shots[0]).toBe(0);
      const deltas = shots.slice(1).map((tick, i) => tick - (shots[i] ?? 0));
      expect(deltas.slice(0, 10)).toEqual(row.firstTenDeltas);
      expect(deltas.every((d) => d === 4 || d === 5 || d === 6)).toBe(true);
      const avg = ((shots[99] ?? 0) - (shots[0] ?? 0)) / 99;
      expect(avg).toBeCloseTo(row.avgTicks, 3);
      if (row.tier === 0) {
        expect(shots).toEqual(Array.from({ length: 100 }, (_, i) => i * 6));
      }
    }
  });

  it("never banks shots while fire is held but firing is disallowed", () => {
    const interval = fireIntervalForHotHands(0);
    let result = stepFireCooldown({ cooldown: 0, canFire: false, fire: true, interval });
    expect(result).toEqual({ cooldown: 0, fires: false });
    result = stepFireCooldown({ cooldown: result.cooldown, canFire: false, fire: true, interval });
    expect(result).toEqual({ cooldown: 0, fires: false });
    // Firing resumes on the first allowed tick with one volley, not a burst.
    result = stepFireCooldown({ cooldown: result.cooldown, canFire: true, fire: true, interval });
    expect(result.fires).toBe(true);
    expect(result.cooldown).toBeCloseTo(interval, 12);
    result = stepFireCooldown({ cooldown: result.cooldown, canFire: true, fire: true, interval });
    expect(result.fires).toBe(false);
  });

  it("carries the negative remainder across ticks and resets it when not firing", () => {
    const interval = fireIntervalForHotHands(1);
    let cooldown = 0;
    // Fire at tick 0, then hold fire through the first negative-remainder tick.
    const firedAt: number[] = [];
    for (let tick = 0; tick < 13; tick += 1) {
      const result = stepFireCooldown({ cooldown, canFire: true, fire: tick !== 12, interval });
      cooldown = result.cooldown;
      if (result.fires) firedAt.push(tick);
    }
    expect(firedAt).toEqual([0, 6, 11]);
    // Cooldown was between 0 and DT when fire released; releasing resets it to 0.
    cooldown = stepFireCooldown({ cooldown, canFire: true, fire: false, interval }).cooldown;
    if (cooldown > 0) {
      for (let i = 0; i < 10 && cooldown > 0; i += 1) {
        cooldown = stepFireCooldown({ cooldown, canFire: true, fire: false, interval }).cooldown;
      }
    }
    expect(cooldown).toBe(0);
    expect(DT).toBe(0.05);
  });

  it("decays an active cooldown down to -DT max while unable to fire, then resets", () => {
    const interval = fireIntervalForHotHands(0);
    let cooldown = 0.1;
    cooldown = stepFireCooldown({ cooldown, canFire: false, fire: true, interval }).cooldown;
    expect(cooldown).toBeCloseTo(0.05, 12);
    cooldown = stepFireCooldown({ cooldown, canFire: false, fire: true, interval }).cooldown;
    expect(cooldown).toBe(0);
    cooldown = stepFireCooldown({ cooldown, canFire: true, fire: false, interval }).cooldown;
    expect(cooldown).toBe(0);
  });

  it("allows firing at most once per tick and fires immediately from neutral cooldown", () => {
    const interval = fireIntervalForHotHands(0);
    const first = stepFireCooldown({ cooldown: 0, canFire: true, fire: true, interval });
    expect(first.fires).toBe(true);
    expect(first.cooldown).toBeCloseTo(0.3, 12);
    const second = stepFireCooldown({
      cooldown: first.cooldown,
      canFire: true,
      fire: true,
      interval,
    });
    expect(second.fires).toBe(false);
  });
});
