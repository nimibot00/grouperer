import type { StaticGeometry } from "@grouperer/sim";
import { describe, expect, it } from "vitest";
import type { BeamModifiers, CombatActor, CreateActorOptions, VolleyParams } from "../src/index.js";
import {
  applyNannyLantern,
  beamDamageFor,
  createCombatActor,
  createEnemyHistory,
  createPlayerStatsBook,
  createTeamStatsBook,
  creditEvents,
  NEUTRAL_TEAM_MODIFIERS,
  recordEnemyHistory,
  resolveCenterAim,
  resolveVolley,
  spreadBeamDirections,
} from "../src/index.js";

const open: StaticGeometry = { bounds: { halfW: 20, halfD: 20 }, circles: [] };

const mods = (patch: Partial<BeamModifiers> = {}): BeamModifiers => ({
  ...NEUTRAL_TEAM_MODIFIERS,
  ...patch,
});

const player = (id: number, x: number, z: number, patch: Partial<CreateActorOptions> = {}) =>
  createCombatActor({ id, kind: "player", x, z, ...patch });

const enemy = (id: number, x: number, z: number, patch: Partial<CreateActorOptions> = {}) =>
  createCombatActor({ id, kind: "gloomling", x, z, ...patch });

function fire(actors: readonly CombatActor[], opts: Partial<VolleyParams> = {}) {
  return resolveVolley({
    actors,
    geometry: open,
    tick: 10,
    shooterId: 1,
    aimX: 1,
    aimZ: 0,
    facingX: 1,
    facingZ: 0,
    viewTick: 10,
    history: createEnemyHistory(),
    modifiers: mods(),
    ...opts,
  });
}

const DEG = Math.PI / 180;

describe("beam helpers", () => {
  it("computes base damage with round-half-up", () => {
    expect(beamDamageFor({ damageMult: 1 })).toBe(14);
    expect(beamDamageFor({ damageMult: 1.3 })).toBe(18); // 18.2
    expect(beamDamageFor({ damageMult: 1.15 })).toBe(16); // 16.1
    expect(beamDamageFor({ damageMult: 0.01 })).toBe(1);
  });

  it("falls back to facing when input aim is zero", () => {
    expect(resolveCenterAim(0, 0, 1, 0)).toEqual({ x: 1, z: 0 });
    expect(resolveCenterAim(0.0001, 0, 0, 1)).toEqual({ x: 0, z: 1 });
    expect(resolveCenterAim(3, 4, 0, 1)).toEqual({ x: 0.6, z: 0.8 });
    expect(resolveCenterAim(Number.NaN, 0, 0, 0)).toEqual({ x: 0, z: -1 });
  });

  it("spreads Twin Wick beams evenly from -5°(n-1) to +5°(n-1)", () => {
    expect(spreadBeamDirections(1, 0, 1)).toEqual([{ x: 1, z: 0 }]);
    const two = spreadBeamDirections(1, 0, 2);
    expect(two[0]?.x).toBeCloseTo(Math.cos(-5 * DEG), 12);
    expect(two[0]?.z).toBeCloseTo(Math.sin(-5 * DEG), 12);
    expect(two[1]?.x).toBeCloseTo(Math.cos(5 * DEG), 12);
    expect(two[1]?.z).toBeCloseTo(Math.sin(5 * DEG), 12);

    const three = spreadBeamDirections(0, 1, 3);
    expect(three[0]?.x).toBeCloseTo(Math.sin(10 * DEG), 12);
    expect(three[0]?.z).toBeCloseTo(Math.cos(10 * DEG), 12);
    expect(three[1]?.x).toBeCloseTo(0, 12);
    expect(three[1]?.z).toBeCloseTo(1, 12);
    expect(three[2]?.x).toBeCloseTo(-Math.sin(10 * DEG), 12);
    expect(three[2]?.z).toBeCloseTo(Math.cos(10 * DEG), 12);
  });
});

describe("basic hitscan", () => {
  it("hits only the nearest enemy without pierce and emits beam + hit events", () => {
    const result = fire([player(1, 0, 0), enemy(100, 5, 0), enemy(101, 8, 0)]);
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(16);
    expect(result.actors.find((a) => a.id === 101)?.hp).toBe(30);
    expect(result.beams).toHaveLength(1);
    expect(result.beams[0]).toMatchObject({
      beamIndex: 0,
      fromX: 0,
      fromZ: 0,
      toX: 11,
      toZ: 0,
      blocked: false,
    });
    expect(result.beams[0]?.hits).toHaveLength(1);
    expect(result.beams[0]?.hits[0]).toMatchObject({ enemyId: 100, x: 5, z: 0 });
    expect(result.beams[0]?.hits[0]?.distance).toBeCloseTo(5 - 0.725, 10);
    expect(result.events).toEqual([
      {
        type: "beam",
        shooterId: 1,
        beamIndex: 0,
        fromX: 0,
        fromZ: 0,
        toX: 11,
        toZ: 0,
        hits: [{ enemyId: 100, x: 5, z: 0 }],
        allyHits: [],
        blocked: false,
      },
      { type: "hit", shooterId: 1, targetId: 100, damage: 14, source: "beam", x: 5, z: 0 },
    ]);

    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]?.damageDealt).toBe(14);
    expect(team.kills).toBe(0);
  });

  it("credits kills and caps applied damage at remaining HP", () => {
    const result = fire([player(1, 0, 0), enemy(100, 5, 0, { hp: 10 })]);
    expect(result.actors.find((a) => a.id === 100)).toMatchObject({
      hp: 0,
      status: "dead",
      solid: false,
    });
    expect(result.events.map((e) => e.type)).toEqual(["beam", "hit", "kill"]);
    const hit = result.events.find((e) => e.type === "hit");
    expect(hit).toMatchObject({ damage: 10, source: "beam" });
    expect(result.beams[0]?.hits).toHaveLength(1);
    const stats = createPlayerStatsBook([1]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]).toMatchObject({ damageDealt: 10, kills: 1 });
    expect(team.kills).toBe(1);
  });

  it("never damages an enemy that died earlier in the tick", () => {
    const dead = enemy(100, 5, 0, { hp: 0, status: "dead" });
    const alive = enemy(101, 8, 0);
    const result = fire([player(1, 0, 0), dead, alive], { modifiers: mods({ pierce: 1 }) });
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([101]);
    expect(result.events.filter((e) => e.type === "hit")).toHaveLength(1);
  });

  it("uses the beam range modifier and width modifier", () => {
    const outOfRange = fire([player(1, 0, 0), enemy(100, 12, 0)]);
    expect(outOfRange.beams[0]?.hits).toEqual([]);
    const longReach = fire([player(1, 0, 0), enemy(100, 12, 0)], {
      modifiers: mods({ rangeMult: 1.3 }),
    });
    expect(longReach.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
    expect(longReach.beams[0]?.toX).toBeCloseTo(14.3, 10);

    expect(fire([player(1, 0, 0), enemy(100, 5, 0.7)]).beams[0]?.hits).toHaveLength(1);
    expect(fire([player(1, 0, 0), enemy(100, 5, 0.8)]).beams[0]?.hits).toEqual([]);
    const wide = fire([player(1, 0, 0), enemy(100, 5, 0.85)], {
      modifiers: mods({ widthMult: 2 }),
    });
    expect(wide.beams[0]?.hits).toHaveLength(1);
    expect(
      fire([player(1, 0, 0), enemy(100, 5, 0.95)], { modifiers: mods({ widthMult: 2 }) }).beams[0]
        ?.hits,
    ).toEqual([]);
  });

  it("is blocked by static circles and stops at TMax", () => {
    const geometry: StaticGeometry = {
      bounds: { halfW: 20, halfD: 20 },
      circles: [{ x: 3, z: 0, r: 0.8 }],
    };
    const result = fire([player(1, 0, 0), enemy(100, 1, 0), enemy(101, 5, 0)], {
      geometry,
      modifiers: mods({ pierce: 1 }),
    });
    expect(result.beams[0]?.blocked).toBe(true);
    expect(result.beams[0]?.toX).toBeCloseTo(2.2, 10);
    expect(result.beams[0]?.toZ).toBeCloseTo(0, 10);
    // Enemy in front of the pillar is hit; the enemy behind it is protected.
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
    expect(result.actors.find((a) => a.id === 101)?.hp).toBe(30);
    expect(result.events[0]).toMatchObject({ type: "beam", blocked: true });
  });

  it("is blocked by room bounds", () => {
    const geometry: StaticGeometry = { bounds: { halfW: 10, halfD: 10 }, circles: [] };
    const result = fire([player(1, 8, 0), enemy(100, 9.5, 0)], { geometry });
    expect(result.beams[0]?.blocked).toBe(true);
    expect(result.beams[0]?.toX).toBeCloseTo(10, 10);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
  });

  it("returns no-op for a missing, downed, or out shooter", () => {
    expect(fire([enemy(100, 5, 0)]).events).toEqual([]);
    expect(fire([player(1, 0, 0, { status: "downed", hp: 0 }), enemy(100, 5, 0)]).events).toEqual(
      [],
    );
    expect(fire([player(1, 0, 0, { status: "out", hp: 0 }), enemy(100, 5, 0)]).events).toEqual([]);
  });
});

describe("piercing and ordering", () => {
  it("hits up to 1 + pierce enemies sorted by distance along the ray", () => {
    const actors = [player(1, 0, 0), enemy(100, 6, 0), enemy(101, 3, 0), enemy(102, 9, 0)];
    const onePierce = fire(actors, { modifiers: mods({ pierce: 1 }) });
    expect(onePierce.beams[0]?.hits.map((h) => h.enemyId)).toEqual([101, 100]);
    expect(onePierce.events.filter((e) => e.type === "hit").map((e) => e.targetId)).toEqual([
      101, 100,
    ]);
    expect(onePierce.actors.find((a) => a.id === 101)?.hp).toBe(16);
    expect(onePierce.actors.find((a) => a.id === 100)?.hp).toBe(16);
    expect(onePierce.actors.find((a) => a.id === 102)?.hp).toBe(30);

    const twoPierce = fire(actors, { modifiers: mods({ pierce: 2 }) });
    expect(twoPierce.beams[0]?.hits.map((h) => h.enemyId)).toEqual([101, 100, 102]);
    expect(twoPierce.events.filter((e) => e.type === "kill")).toHaveLength(0);
  });

  it("stops piercing at a kill and continues with remaining pierce", () => {
    const actors = [player(1, 0, 0), enemy(100, 3, 0, { hp: 5 }), enemy(101, 6, 0)];
    const result = fire(actors, { modifiers: mods({ pierce: 1 }) });
    expect(result.events.map((e) => e.type)).toEqual(["beam", "hit", "kill", "hit"]);
    expect(result.actors.find((a) => a.id === 101)?.hp).toBe(16);
  });
});

describe("rewind and viewTick clamp (0/60/120/180 ms RTT)", () => {
  it("hits the enemy where the shooter saw it at viewTick", () => {
    for (const rttMs of [0, 60, 120, 180]) {
      const tick = 40;
      const delayTicks = Math.min(5, Math.round(rttMs / 50));
      const viewTick = tick - delayTicks;
      let history = createEnemyHistory();
      for (let t = tick - 7; t <= tick; t += 1) {
        const z = (t - viewTick) * 1.0;
        history = recordEnemyHistory(history, t, [enemy(100, 5, z)]);
      }
      // Current enemy has moved well off the aim ray for any nonzero delay.
      const current = enemy(100, 5, delayTicks * 1.0);
      const result = fire([player(1, 0, 0), current], {
        tick,
        viewTick,
        history,
      });
      expect(result.beams[0]?.hits).toHaveLength(1);
      expect(result.beams[0]?.hits[0]).toMatchObject({ enemyId: 100, x: 5, z: 0 });
      expect(result.beams[0]?.hits[0]?.distance).toBeCloseTo(5 - 0.725, 10);
      expect(result.actors.find((a) => a.id === 100)?.hp).toBe(16);
    }
  });

  it("never rewinds more than 5 ticks even for a far-past viewTick", () => {
    const tick = 10;
    let history = createEnemyHistory();
    for (let t = 0; t <= tick; t += 1) {
      // Off the ray at tick 5, on the ray from tick 6 onward; current position is on the ray.
      const z = t <= 5 ? 3 : 0;
      history = recordEnemyHistory(history, t, [enemy(100, 5, z)]);
    }
    const current = enemy(100, 5, 0);
    const clampedTo5 = fire([player(1, 0, 0), current], { tick, viewTick: 0, history });
    expect(clampedTo5.beams[0]?.hits).toEqual([]);
    const atSix = fire([player(1, 0, 0), current], { tick, viewTick: 6, history });
    expect(atSix.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
  });

  it("tests enemies spawned after viewTick at their current position", () => {
    const tick = 10;
    let history = createEnemyHistory();
    for (let t = 5; t <= tick; t += 1) {
      history = recordEnemyHistory(history, t, [enemy(100, 8, 0.9)]);
    }
    const spawned = enemy(200, 5, 0.1);
    const result = fire([player(1, 0, 0), enemy(100, 8, 0.9), spawned], {
      tick,
      viewTick: 8,
      history,
    });
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([200]);
    expect(result.actors.find((a) => a.id === 200)?.hp).toBe(16);
  });
});

describe("Twin Wick", () => {
  it("resolves two beams at ±5° independently", () => {
    const off = 5 * Math.tan(5 * DEG);
    const result = fire([player(1, 0, 0), enemy(100, 5, -off), enemy(101, 5, off)], {
      modifiers: mods({ beamCount: 2 }),
    });
    expect(result.beams).toHaveLength(2);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
    expect(result.beams[1]?.hits.map((h) => h.enemyId)).toEqual([101]);
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(16);
    expect(result.actors.find((a) => a.id === 101)?.hp).toBe(16);
    expect(result.events.filter((e) => e.type === "beam").map((e) => e.beamIndex)).toEqual([0, 1]);
  });

  it("resolves three beams at -10°, 0°, +10°", () => {
    const off = 5 * Math.tan(10 * DEG);
    const result = fire(
      [player(1, 0, 0), enemy(100, 5, -off), enemy(101, 5, 0), enemy(102, 5, off)],
      { modifiers: mods({ beamCount: 3 }) },
    );
    expect(result.beams).toHaveLength(3);
    expect(result.beams.map((b) => b.hits.map((h) => h.enemyId))).toEqual([[100], [101], [102]]);
  });

  it("lets multiple beams hit the same enemy independently", () => {
    const result = fire([player(1, 0, 0), enemy(100, 2, 0, { hp: 100, maxHp: 100 })], {
      modifiers: mods({ beamCount: 3 }),
    });
    expect(result.beams.map((b) => b.hits.length)).toEqual([1, 1, 1]);
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(100 - 42);
    expect(result.events.filter((e) => e.type === "hit")).toHaveLength(3);
  });
});

describe("Nanny Lantern", () => {
  it("tier I bends toward the nearest enemy within 4 u perpendicular distance", () => {
    const result = fire([player(1, 0, 0), enemy(100, 5, 1.5)]);
    const nanny = fire([player(1, 0, 0), enemy(100, 5, 1.5)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    expect(result.beams[0]?.hits).toEqual([]);
    expect(nanny.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
    const len = Math.hypot(5, 1.5);
    expect(nanny.beams[0]?.dirX).toBeCloseTo(5 / len, 10);
    expect(nanny.beams[0]?.dirZ).toBeCloseTo(1.5 / len, 10);
  });

  it("tier I caps the bend at 35° and ignores targets past 4 u perpendicular or out of range", () => {
    const capped = fire([player(1, 0, 0), enemy(100, 3, 3)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    expect(capped.beams[0]?.dirX).toBeCloseTo(Math.cos(35 * DEG), 10);
    expect(capped.beams[0]?.dirZ).toBeCloseTo(Math.sin(35 * DEG), 10);
    expect(capped.beams[0]?.hits).toEqual([]);

    const tooFarPerp = fire([player(1, 0, 0), enemy(100, 5, 4.5)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    expect(tooFarPerp.beams[0]?.dirX).toBeCloseTo(1, 12);
    expect(tooFarPerp.beams[0]?.dirZ).toBeCloseTo(0, 12);

    const outOfRange = fire([player(1, 0, 0), enemy(100, 12, 1)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    expect(outOfRange.beams[0]?.dirX).toBeCloseTo(1, 12);

    const behind = fire([player(1, 0, 0), enemy(100, -5, 0.5)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    expect(behind.beams[0]?.dirX).toBeCloseTo(1, 12);
  });

  it("tier I picks the nearest eligible enemy (ties lowest id)", () => {
    const nearest = fire([player(1, 0, 0), enemy(100, 8, -1), enemy(101, 5, 1.5)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    const len = Math.hypot(5, 1.5);
    expect(nearest.beams[0]?.dirX).toBeCloseTo(5 / len, 10);
    expect(nearest.beams[0]?.dirZ).toBeCloseTo(1.5 / len, 10);

    const tie = fire([player(1, 0, 0), enemy(102, 2, 1), enemy(100, 2, -1)], {
      modifiers: mods({ nannyTier: 1 }),
    });
    // Both at distance sqrt(5); lower id (100, negative z) wins.
    expect(tie.beams[0]?.dirZ).toBeLessThan(0);
  });

  it("tier II targets the nearest enemy in range regardless of input aim", () => {
    const result = fire([player(1, 0, 0), enemy(100, 5, 1), enemy(101, 8, 0)], {
      modifiers: mods({ nannyTier: 2 }),
      aimX: 0,
      aimZ: -1,
      facingX: 0,
      facingZ: -1,
    });
    const len = Math.hypot(5, 1);
    expect(result.beams[0]?.dirX).toBeCloseTo(5 / len, 10);
    expect(result.beams[0]?.dirZ).toBeCloseTo(1 / len, 10);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
  });

  it("tier II ties go to the lowest entity id and no target keeps input aim", () => {
    const tie = fire([player(1, 0, 0), enemy(102, 5, 1), enemy(100, 5, 1)], {
      modifiers: mods({ nannyTier: 2 }),
      aimX: 0,
      aimZ: 1,
    });
    expect(tie.beams[0]?.dirX).toBeCloseTo(5 / Math.hypot(5, 1), 10);
    expect(tie.beams[0]?.dirZ).toBeCloseTo(1 / Math.hypot(5, 1), 10);
    // Both are at the same position, so each beam hits the lower-id target first.
    expect(tie.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);

    const none = fire([player(1, 0, 0), enemy(100, 12, 0)], {
      modifiers: mods({ nannyTier: 2 }),
      aimX: 0,
      aimZ: 1,
    });
    expect(none.beams[0]?.dirX).toBeCloseTo(0, 12);
    expect(none.beams[0]?.dirZ).toBeCloseTo(1, 12);
  });

  it("tier II ignores allies when selecting a target", () => {
    const result = fire([player(1, 0, 0), player(2, 3, 0), enemy(100, 7, 0.5)], {
      modifiers: mods({ nannyTier: 2, friendlyFireEnabled: true, allyBeamDamagePct: 0.5 }),
      aimX: 0,
      aimZ: -1,
    });
    const len = Math.hypot(7, 0.5);
    expect(result.beams[0]?.dirX).toBeCloseTo(7 / len, 10);
    expect(result.beams[0]?.dirZ).toBeCloseTo(0.5 / len, 10);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
  });

  it("tier II centers Twin Wick and only the center beam auto-targets", () => {
    const result = fire([player(1, 0, 0), enemy(100, 6, 0.8), enemy(101, 6, -2.5)], {
      modifiers: mods({ nannyTier: 2, beamCount: 3 }),
    });
    const centerAngle = Math.atan2(0.8, 6);
    // Center beam points at the nearest enemy; side beams are ±10° around that angle.
    expect(Math.atan2(result.beams[1]?.dirZ ?? 0, result.beams[1]?.dirX ?? 1)).toBeCloseTo(
      centerAngle,
      10,
    );
    expect(Math.atan2(result.beams[0]?.dirZ ?? 0, result.beams[0]?.dirX ?? 1)).toBeCloseTo(
      centerAngle - 10 * DEG,
      10,
    );
    expect(Math.atan2(result.beams[2]?.dirZ ?? 0, result.beams[2]?.dirX ?? 1)).toBeCloseTo(
      centerAngle + 10 * DEG,
      10,
    );
  });

  it("applyNannyLantern is pure and tier 0 is identity", () => {
    const aim = { x: 0, z: -1 };
    const enemies = [{ id: 1, x: 0, z: -5, radius: 0.55 }];
    expect(applyNannyLantern(0, 0, aim, enemies, 11, 0)).toBe(aim);
    expect(applyNannyLantern(0, 0, aim, [], 11, 2)).toBe(aim);
    expect(applyNannyLantern(0, 0, aim, [], 11, 1)).toBe(aim);
  });
});

describe("Sibling Rivalry ally beams", () => {
  const sibling = mods({ friendlyFireEnabled: true, allyBeamDamagePct: 0.5 });

  it("deals no ally damage without the cursed boon", () => {
    const result = fire([player(1, 0, 0), player(2, 3, 0), enemy(100, 6, 0)]);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(100);
    expect(result.beams[0]?.allyHits).toEqual([]);
    expect(result.events.some((e) => e.type === "hit" && e.targetId === 2)).toBe(false);
  });

  it("deals 50% ally damage, hits all standing allies, and does not block or consume pierce", () => {
    const result = fire(
      [player(1, 0, 0), player(2, 2, 0), player(3, 4, 0), enemy(100, 6, 0), enemy(101, 8, 0)],
      { modifiers: { ...sibling, pierce: 1 } },
    );
    expect(result.actors.find((a) => a.id === 2)).toMatchObject({ hp: 93, invulnerableTicks: 7 });
    expect(result.actors.find((a) => a.id === 3)?.hp).toBe(93);
    expect(result.beams[0]?.allyHits.map((h) => h.targetId)).toEqual([2, 3]);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100, 101]);
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(16);
    expect(result.actors.find((a) => a.id === 101)?.hp).toBe(16);
    const allyHits = result.events.filter((e) => e.type === "hit" && e.source === "ally_beam");
    expect(allyHits).toHaveLength(2);
    expect(allyHits[0]).toMatchObject({
      shooterId: 1,
      targetId: 2,
      damage: 7,
      x: 2,
      z: 0,
    });
    expect(result.events[0]).toMatchObject({
      type: "beam",
      allyHits: [
        { targetId: 2, x: 2, z: 0 },
        { targetId: 3, x: 4, z: 0 },
      ],
    });
    // Ally damage is not counted in damageDealt.
    const stats = createPlayerStatsBook([1, 2]);
    const team = createTeamStatsBook();
    creditEvents(stats, team, result.events);
    expect(stats[1]?.damageDealt).toBe(28);
  });

  it("uses the boosted beam damage for ally damage (Sibling Rivalry +30%)", () => {
    const result = fire([player(1, 0, 0), player(2, 3, 0), enemy(100, 6, 0)], {
      modifiers: mods({ friendlyFireEnabled: true, allyBeamDamagePct: 0.5, damageMult: 1.3 }),
    });
    // Beam 18 -> ally 9.
    expect(result.actors.find((a) => a.id === 100)?.hp).toBe(30 - 18);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(91);
  });

  it("clamps ally damage to leave at least 1 HP and emits no hit when clamped to 0", () => {
    const low = fire([player(1, 0, 0), player(2, 3, 0, { hp: 2 }), enemy(100, 6, 0)], {
      modifiers: sibling,
    });
    expect(low.actors.find((a) => a.id === 2)).toMatchObject({ hp: 1, status: "up" });
    const hit = low.events.find((e) => e.type === "hit" && e.targetId === 2);
    expect(hit).toMatchObject({ damage: 1, source: "ally_beam" });

    const atOne = fire([player(1, 0, 0), player(2, 3, 0, { hp: 1 }), enemy(100, 6, 0)], {
      modifiers: sibling,
    });
    expect(atOne.actors.find((a) => a.id === 2)).toMatchObject({
      hp: 1,
      status: "up",
      invulnerableTicks: 0,
    });
    expect(atOne.events.some((e) => e.type === "hit" && e.targetId === 2)).toBe(false);
    expect(atOne.beams[0]?.allyHits).toEqual([]);
  });

  it("respects ally i-frames and takes no damage or i-frame change", () => {
    const result = fire(
      [player(1, 0, 0), player(2, 3, 0, { invulnerableTicks: 4 }), enemy(100, 6, 0)],
      { modifiers: sibling },
    );
    expect(result.actors.find((a) => a.id === 2)).toMatchObject({ hp: 100, invulnerableTicks: 4 });
    expect(result.events.some((e) => e.type === "hit" && e.targetId === 2)).toBe(false);
    expect(result.beams[0]?.hits.map((h) => h.enemyId)).toEqual([100]);
  });

  it("skips downed and out allies and never hits the shooter", () => {
    const result = fire(
      [
        player(1, 0, 0),
        player(2, 2, 0, { status: "downed", hp: 0 }),
        player(3, 4, 0, { status: "out", hp: 0 }),
        enemy(100, 6, 0),
      ],
      { modifiers: sibling },
    );
    expect(result.beams[0]?.allyHits).toEqual([]);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(0);
    expect(result.actors.find((a) => a.id === 3)?.hp).toBe(0);
    expect(result.events.filter((e) => e.type === "hit")).toHaveLength(1);
  });

  it("applies Doorstop to braced allies", () => {
    const result = fire([player(1, 0, 0), player(2, 3, 0, { braceTicks: 8 }), enemy(100, 6, 0)], {
      modifiers: { ...sibling, bracedDamageTakenMult: 0.8 },
    });
    // 14 -> ally 7 -> Doorstop 1 (x0.8) = 5.6 -> 6.
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(94);
  });

  it("hits a standing ally once per hit and i-frames block later beams", () => {
    const result = fire([player(1, 0, 0), player(2, 3, 0), enemy(100, 6, 5)], {
      modifiers: { ...sibling, beamCount: 2 },
    });
    // Both ±5° beams cross the ally at (3, 0); the first grants 7 i-frames.
    expect(result.actors.find((a) => a.id === 2)).toMatchObject({ hp: 93, invulnerableTicks: 7 });
    const allyHits = result.events.filter((e) => e.type === "hit" && e.targetId === 2);
    expect(allyHits).toHaveLength(1);
  });

  it("Twin Wick spread can hit different allies on different beams", () => {
    const off = 5 * Math.tan(5 * DEG);
    const result = fire(
      [player(1, 0, 0), player(2, 5, -off), player(3, 5, off), enemy(100, 15, 0)],
      { modifiers: { ...sibling, beamCount: 2 } },
    );
    expect(result.beams[0]?.allyHits.map((h) => h.targetId)).toEqual([2]);
    expect(result.beams[1]?.allyHits.map((h) => h.targetId)).toEqual([3]);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(93);
    expect(result.actors.find((a) => a.id === 3)?.hp).toBe(93);
  });

  it("tests allies at their current positions (no rewind)", () => {
    const tick = 10;
    let history = createEnemyHistory();
    for (let t = 0; t <= tick; t += 1) {
      history = recordEnemyHistory(history, t, [enemy(100, 15, 0)]);
    }
    const result = fire([player(1, 0, 0), player(2, 3, 1.5), enemy(100, 15, 0)], {
      tick,
      viewTick: 5,
      history,
      modifiers: sibling,
    });
    // Ally is off the ray at its current position, so no ally hit.
    expect(result.beams[0]?.allyHits).toEqual([]);
    expect(result.actors.find((a) => a.id === 2)?.hp).toBe(100);
  });
});

describe("volley determinism and input-order independence", () => {
  it("produces identical results for repeated calls and reversed actor input order", () => {
    const actors = [
      player(1, 0, 0),
      player(2, 3, 0.2),
      enemy(100, 5, 0),
      enemy(101, 7, 0.5, { hp: 20 }),
    ];
    const opts = {
      modifiers: mods({
        beamCount: 2,
        pierce: 1,
        nannyTier: 1,
        friendlyFireEnabled: true,
        allyBeamDamagePct: 0.5,
      }),
      tick: 10,
      viewTick: 9,
    };
    const a = fire(actors, opts);
    const b = fire([...actors].reverse(), opts);
    expect(a).toEqual(b);
    expect(a.events.length).toBeGreaterThan(0);
  });
});
