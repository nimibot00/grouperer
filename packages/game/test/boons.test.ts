import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { BoonId, BoonRarity, OwnedBoons, TeamModifiers } from "../src/index.js";
import {
  applyHeartyStewPick,
  BOON_DEFINITIONS,
  BOON_IDS,
  BOON_OFFER_COUNT,
  BOON_PICK_MAX,
  computeTeamModifiers,
  createCombatActor,
  eligibleBoons,
  HEARTY_STEW_HP_PER_TIER,
  NEUTRAL_TEAM_MODIFIERS,
  ownedBoonList,
  RARITY_WEIGHTS,
  reviveTicksFor,
} from "../src/index.js";

function expectMods(
  owned: OwnedBoons,
  expected: Partial<Record<keyof TeamModifiers, number | boolean>>,
) {
  const mods = computeTeamModifiers(owned);
  for (const [key, value] of Object.entries(expected) as [
    keyof TeamModifiers,
    number | boolean,
  ][]) {
    if (typeof value === "number") {
      expect(mods[key], `${String(key)} for ${JSON.stringify(owned)}`).toBeCloseTo(value, 10);
    } else {
      expect(mods[key], `${String(key)} for ${JSON.stringify(owned)}`).toBe(value);
    }
  }
}

describe("boon registry", () => {
  it("defines exactly 14 boons: 10 common, 3 rare, 1 cursed", () => {
    expect(BOON_IDS).toHaveLength(14);
    const byRarity: Record<BoonRarity, string[]> = { common: [], rare: [], cursed: [] };
    for (const id of BOON_IDS) {
      const def = BOON_DEFINITIONS[id];
      expect(def.id).toBe(id);
      byRarity[def.rarity].push(def.name);
      expect(def.maxTier).toBeGreaterThanOrEqual(1);
    }
    expect(byRarity.common).toHaveLength(10);
    expect(byRarity.rare).toHaveLength(3);
    expect(byRarity.cursed).toHaveLength(1);
    expect(byRarity.cursed).toEqual(["Sibling Rivalry"]);
    expect(byRarity.rare.sort()).toEqual(["Bean Dinner", "Nanny Lantern", "Twin Wick"]);
    expect(BOON_DEFINITIONS.sibling_rivalry.rarity).toBe("cursed");
    expect(BOON_DEFINITIONS.bean_dinner.maxTier).toBe(1);
    expect(BOON_DEFINITIONS.nanny_lantern.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.twin_wick.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.sharp_wick.maxTier).toBe(3);
    expect(BOON_DEFINITIONS.hot_hands.maxTier).toBe(3);
    expect(BOON_DEFINITIONS.hearty_stew.maxTier).toBe(3);
    expect(BOON_DEFINITIONS.long_reach.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.second_helpings.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.big_boots.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.shoulder_pads.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.doorstop.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.helping_hands.maxTier).toBe(2);
    expect(BOON_DEFINITIONS.skewer.maxTier).toBe(2);
    expect(RARITY_WEIGHTS).toEqual({ common: 3, rare: 1, cursed: 1 });
    expect(BOON_OFFER_COUNT).toBe(3);
    expect(BOON_PICK_MAX).toBe(5);
    expect(HEARTY_STEW_HP_PER_TIER).toBe(20);
  });
});

describe("computeTeamModifiers", () => {
  it("matches the neutral modifiers with no boons and returns a frozen object", () => {
    const mods = computeTeamModifiers({});
    expect(mods).toEqual(NEUTRAL_TEAM_MODIFIERS);
    expect(Object.isFrozen(mods)).toBe(true);
  });

  it("golden values for every boon tier", () => {
    expectMods({ sharp_wick: 1 }, { damageMult: 1.15 });
    expectMods({ sharp_wick: 2 }, { damageMult: 1.3 });
    expectMods({ sharp_wick: 3 }, { damageMult: 1.45 });

    expectMods({ hot_hands: 1 }, { fireInterval: 0.3 / 1.12 });
    expectMods({ hot_hands: 2 }, { fireInterval: 0.3 / 1.24 });
    expectMods({ hot_hands: 3 }, { fireInterval: 0.3 / 1.36 });

    expectMods({ long_reach: 1 }, { rangeMult: 1.15, widthMult: 1.1 });
    expectMods({ long_reach: 2 }, { rangeMult: 1.3, widthMult: 1.2 });

    expectMods({ hearty_stew: 1 }, { bonusMaxHp: 20 });
    expectMods({ hearty_stew: 2 }, { bonusMaxHp: 40 });
    expectMods({ hearty_stew: 3 }, { bonusMaxHp: 60 });

    expectMods({ second_helpings: 1 }, { roomClearHealPct: 0.27 });
    expectMods({ second_helpings: 2 }, { roomClearHealPct: 0.39 });

    expectMods({ big_boots: 1 }, { moveSpeedMult: 1.1, massMult: 1.3 });
    expectMods({ big_boots: 2 }, { moveSpeedMult: 1.2, massMult: 1.6 });

    expectMods({ shoulder_pads: 1 }, { shoveForceMult: 1.35, shoveDamageMult: 1.5 });
    expectMods({ shoulder_pads: 2 }, { shoveForceMult: 1.7, shoveDamageMult: 2.0 });

    expectMods({ doorstop: 1 }, { bracedDamageTakenMult: 0.8 });
    expectMods({ doorstop: 2 }, { bracedDamageTakenMult: 0.6 });

    expectMods({ helping_hands: 1 }, { reviveTimeMult: 0.75, reviveHpPct: 0.6 });
    expectMods({ helping_hands: 2 }, { reviveTimeMult: 0.5, reviveHpPct: 0.7 });

    expectMods({ skewer: 1 }, { pierce: 1 });
    expectMods({ skewer: 2 }, { pierce: 2 });

    expectMods({ nanny_lantern: 1 }, { nannyTier: 1 });
    expectMods({ nanny_lantern: 2 }, { nannyTier: 2 });

    expectMods({ twin_wick: 1 }, { beamCount: 2 });
    expectMods({ twin_wick: 2 }, { beamCount: 3 });

    expectMods({ bean_dinner: 1 }, { damageMult: 1.2, beanDinner: true });

    expectMods(
      { sibling_rivalry: 1 },
      {
        damageMult: 1.3,
        friendlyFireEnabled: true,
        allyBeamDamagePct: 0.5,
      },
    );
  });

  it("golden combination: all boons at max tier", () => {
    const all: OwnedBoons = Object.fromEntries(
      BOON_IDS.map((id) => [id, BOON_DEFINITIONS[id].maxTier]),
    ) as Record<BoonId, number>;
    expectMods(all, {
      damageMult: 1.95,
      fireInterval: 0.3 / 1.36,
      rangeMult: 1.3,
      widthMult: 1.2,
      beamCount: 3,
      pierce: 2,
      nannyTier: 2,
      friendlyFireEnabled: true,
      allyBeamDamagePct: 0.5,
      bonusMaxHp: 60,
      roomClearHealPct: 0.39,
      moveSpeedMult: 1.2,
      massMult: 1.6,
      shoveForceMult: 1.7,
      shoveDamageMult: 2,
      bracedDamageTakenMult: 0.6,
      reviveTimeMult: 0.5,
      reviveHpPct: 0.7,
      beanDinner: true,
    });
  });

  it("golden representative mix (Sharp Wick II, Sibling Rivalry, Doorstop I, Helping Hands I)", () => {
    expectMods(
      { sharp_wick: 2, sibling_rivalry: 1, doorstop: 1, helping_hands: 1 },
      {
        damageMult: 1.3 + 0.3,
        friendlyFireEnabled: true,
        allyBeamDamagePct: 0.5,
        bracedDamageTakenMult: 0.8,
        reviveTimeMult: 0.75,
        reviveHpPct: 0.6,
      },
    );
  });

  it("clamps tiers to max, ignores zero/negative/NaN, and ignores unknown boons", () => {
    expectMods({ sharp_wick: 99 }, { damageMult: 1.45 });
    expectMods({ nanny_lantern: 99 }, { nannyTier: 2, beamCount: 1 });
    expectMods({ doorstop: -3 }, { bracedDamageTakenMult: 1 });
    expectMods({ hot_hands: Number.NaN }, { fireInterval: 0.3 });
    expectMods({ sharp_wick: 0 }, { damageMult: 1 });
    expectMods({ hot_hands: 1.9 }, { fireInterval: 0.3 / 1.12 });
    const unknown = { sharp_wick: 1, bogus: 9 } as unknown as OwnedBoons;
    expect(computeTeamModifiers(unknown).damageMult).toBeCloseTo(1.15, 12);
  });

  it("property: any owned tiers produce finite modifiers within C4 bounds", () => {
    const ownedArb = fc.record(
      Object.fromEntries(BOON_IDS.map((id) => [id, fc.integer({ min: -2, max: 6 })])) as Record<
        BoonId,
        fc.Arbitrary<number>
      >,
    );
    fc.assert(
      fc.property(ownedArb, (owned) => {
        const m = computeTeamModifiers(owned);
        expect(Object.isFrozen(m)).toBe(true);
        for (const value of Object.values(m)) {
          if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
        }
        expect(m.damageMult).toBeGreaterThanOrEqual(1);
        expect(m.damageMult).toBeLessThanOrEqual(1.95 + 1e-12);
        expect(m.fireInterval).toBeGreaterThanOrEqual(0.3 / 1.36 - 1e-12);
        expect(m.fireInterval).toBeLessThanOrEqual(0.3 + 1e-12);
        expect(m.rangeMult).toBeGreaterThanOrEqual(1);
        expect(m.rangeMult).toBeLessThanOrEqual(1.3 + 1e-12);
        expect(m.widthMult).toBeGreaterThanOrEqual(1);
        expect(m.widthMult).toBeLessThanOrEqual(1.2 + 1e-12);
        expect([1, 2, 3]).toContain(m.beamCount);
        expect([0, 1, 2]).toContain(m.pierce);
        expect([0, 1, 2]).toContain(m.nannyTier);
        expect(m.friendlyFireEnabled).toBe(m.allyBeamDamagePct > 0);
        expect(m.allyBeamDamagePct).toBeLessThanOrEqual(0.5);
        expect([0, 20, 40, 60]).toContain(m.bonusMaxHp);
        expect(m.roomClearHealPct).toBeGreaterThanOrEqual(0.15 - 1e-12);
        expect(m.roomClearHealPct).toBeLessThanOrEqual(0.39 + 1e-12);
        expect(m.moveSpeedMult).toBeGreaterThanOrEqual(1);
        expect(m.moveSpeedMult).toBeLessThanOrEqual(1.2 + 1e-12);
        expect(m.massMult).toBeGreaterThanOrEqual(1);
        expect(m.massMult).toBeLessThanOrEqual(1.6 + 1e-12);
        expect(m.shoveForceMult).toBeGreaterThanOrEqual(1);
        expect(m.shoveForceMult).toBeLessThanOrEqual(1.7 + 1e-12);
        expect(m.shoveDamageMult).toBeGreaterThanOrEqual(1);
        expect(m.shoveDamageMult).toBeLessThanOrEqual(2 + 1e-12);
        expect(m.bracedDamageTakenMult).toBeGreaterThanOrEqual(0.6 - 1e-12);
        expect(m.bracedDamageTakenMult).toBeLessThanOrEqual(1);
        expect(m.reviveTimeMult).toBeGreaterThanOrEqual(0.5 - 1e-12);
        expect(m.reviveTimeMult).toBeLessThanOrEqual(1);
        expect(m.reviveHpPct).toBeGreaterThanOrEqual(0.5 - 1e-12);
        expect(m.reviveHpPct).toBeLessThanOrEqual(0.7 + 1e-12);
      }),
      { numRuns: 100 },
    );
  });
});

describe("ownership helpers", () => {
  it("lists eligible boons and owned boons with clamped tiers", () => {
    expect(eligibleBoons({})).toHaveLength(14);
    expect(eligibleBoons({ bean_dinner: 1 })).not.toContain("bean_dinner");
    expect(eligibleBoons({ sibling_rivalry: 99 })).not.toContain("sibling_rivalry");
    // With 5 maxed picks (including single-tier rares), at least 9 boons remain eligible.
    const picked: OwnedBoons = {
      sharp_wick: 3,
      hot_hands: 3,
      hearty_stew: 3,
      bean_dinner: 1,
      sibling_rivalry: 1,
    };
    expect(eligibleBoons(picked).length).toBeGreaterThanOrEqual(9);
    expect(ownedBoonList({ sharp_wick: 2, doorstop: 0, twin_wick: 99 })).toEqual([
      { id: "sharp_wick", tier: 2 },
      { id: "twin_wick", tier: 2 },
    ]);
  });

  it("reviveTicksFor matches Helping Hands timings (2.5 s / 1.875 s / 1.25 s)", () => {
    expect(reviveTicksFor(computeTeamModifiers({}))).toBe(50);
    expect(reviveTicksFor(computeTeamModifiers({ helping_hands: 1 }))).toBe(38);
    expect(reviveTicksFor(computeTeamModifiers({ helping_hands: 2 }))).toBe(25);
  });
});

describe("applyHeartyStewPick", () => {
  const makeActor = (
    id: number,
    kind: "player" | "gloomling",
    hp: number,
    maxHp: number,
    status: "up" | "downed" | "out" = "up",
  ) => createCombatActor({ id, kind, x: 0, z: 0, hp, maxHp, status });

  it("adds 20 max HP to all players, heals standing players by 20 (capped), leaves downed/out HP", () => {
    const actors = [
      makeActor(4, "player", 100, 100),
      makeActor(1, "player", 50, 100),
      makeActor(2, "player", 0, 100, "downed"),
      makeActor(3, "player", 0, 100, "out"),
      makeActor(100, "gloomling", 20, 30),
    ];
    const result = applyHeartyStewPick(actors);
    expect(result.map((a) => a.id)).toEqual([1, 2, 3, 4, 100]);
    expect(result.find((a) => a.id === 1)).toMatchObject({ hp: 70, maxHp: 120 });
    expect(result.find((a) => a.id === 4)).toMatchObject({ hp: 120, maxHp: 120 });
    expect(result.find((a) => a.id === 2)).toMatchObject({ hp: 0, maxHp: 120, status: "downed" });
    expect(result.find((a) => a.id === 3)).toMatchObject({ hp: 0, maxHp: 120, status: "out" });
    expect(result.find((a) => a.id === 100)).toMatchObject({ hp: 20, maxHp: 30 });
    // Input actors are not mutated.
    expect(actors.find((a) => a.id === 1)).toMatchObject({ hp: 50, maxHp: 100 });
  });
});
