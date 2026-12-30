import { describe, expect, it } from "vitest";
import type { BoonId, CreateActorOptions, OwnedBoons, RoomType } from "../src/index.js";
import {
  applyBoonImmediate,
  applyHeartyStewPick,
  BOON_DEFINITIONS,
  BOON_IDS,
  BOON_OFFER_COUNT,
  buildBoonCard,
  buildOfferCards,
  computeTeamModifiers,
  createCombatActor,
  describeBoon,
  eligibleBoonIds,
  generateBoonOffer,
  hashValue,
  pickBoon,
  RARITY_WEIGHTS,
} from "../src/index.js";

const NORMAL_TYPES: readonly RoomType[] = ["attack", "defend", "puzzle"];
const ALL_TYPES: readonly RoomType[] = ["attack", "defend", "puzzle", "elite", "boss"];

function maxAllBoons(): Record<BoonId, number> {
  return Object.fromEntries(BOON_IDS.map((id) => [id, BOON_DEFINITIONS[id].maxTier])) as Record<
    BoonId,
    number
  >;
}

describe("reward offers", () => {
  it("offers 3 distinct eligible boons deterministically on the reward stream", () => {
    const offer = generateBoonOffer("K7M2QX", "n1-0", "attack", {});
    expect(offer).toHaveLength(BOON_OFFER_COUNT);
    expect(new Set(offer).size).toBe(3);
    for (const id of offer) expect(BOON_IDS).toContain(id);
    expect(generateBoonOffer("K7M2QX", "n1-0", "attack", {})).toEqual(offer);
    expect(Object.isFrozen(offer)).toBe(true);
  });

  it("locks golden offers for named nodes and room types", () => {
    expect(generateBoonOffer("K7M2QX", "n1-0", "attack", {})).toEqual([
      "hearty_stew",
      "shoulder_pads",
      "doorstop",
    ]);
    expect(generateBoonOffer("K7M2QX", "n3-1", "defend", { sharp_wick: 1 })).toEqual([
      "sharp_wick",
      "doorstop",
      "long_reach",
    ]);
    expect(generateBoonOffer("R9W4TC", "n4-1", "elite", { hot_hands: 2 })).toEqual([
      "big_boots",
      "bean_dinner",
      "sharp_wick",
    ]);
  });

  it("never offers max-tier boons and rejects unknown room types", () => {
    expect(() => generateBoonOffer("K7M2QX", "n1-0", "lobby" as RoomType, {})).toThrow(RangeError);
    const owned: OwnedBoons = { sharp_wick: 3, bean_dinner: 1, sibling_rivalry: 1 };
    for (let i = 0; i < 20; i += 1) {
      const offer = generateBoonOffer("K7M2QX", `n1-${i}`, "attack", owned);
      expect(offer).not.toContain("sharp_wick");
      expect(offer).not.toContain("bean_dinner");
      expect(offer).not.toContain("sibling_rivalry");
      for (const id of offer) {
        expect((owned[id] ?? 0) < BOON_DEFINITIONS[id].maxTier).toBe(true);
      }
    }
  });

  it("excludes boons whose tier is already at max", () => {
    const owned: OwnedBoons = {
      sharp_wick: 2, // tier 3 still eligible
      hot_hands: 3,
      hearty_stew: 3,
      bean_dinner: 1,
      sibling_rivalry: 1,
    };
    const eligible = eligibleBoonIds(owned);
    expect(eligible).toContain("sharp_wick");
    expect(eligible).not.toContain("hot_hands");
    expect(eligible).not.toContain("hearty_stew");
    expect(eligible).not.toContain("bean_dinner");
    expect(eligible).not.toContain("sibling_rivalry");
    for (let i = 0; i < 20; i += 1) {
      const offer = generateBoonOffer("K7M2QX", `n2-${i}`, "puzzle", owned);
      for (const id of offer) expect(eligible).toContain(id);
    }
  });

  it("returns no offer for boss rooms and when no boons are eligible", () => {
    expect(generateBoonOffer("K7M2QX", "n6-0", "boss", {})).toEqual([]);
    const all = maxAllBoons();
    for (const type of ALL_TYPES) {
      expect(generateBoonOffer("K7M2QX", "n1-0", type, all)).toEqual([]);
    }
  });

  it("guarantees at least one non-common in elite offers when eligible", () => {
    let allHaveNonCommon = true;
    for (let i = 0; i < 80; i += 1) {
      const offer = generateBoonOffer("K7M2QX", `n5-${i}`, "elite", {});
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      if (
        !offer.some(
          (id) =>
            BOON_DEFINITIONS[id].rarity === "rare" || BOON_DEFINITIONS[id].rarity === "cursed",
        )
      ) {
        allHaveNonCommon = false;
      }
    }
    expect(allHaveNonCommon).toBe(true);

    // If every non-common is maxed, elite offers are all common (no impossible guarantee).
    const nonCommonsMaxed: OwnedBoons = {
      nanny_lantern: 2,
      twin_wick: 2,
      bean_dinner: 1,
      sibling_rivalry: 1,
    };
    for (let i = 0; i < 20; i += 1) {
      const offer = generateBoonOffer("K7M2QX", `n5-${i}`, "elite", nonCommonsMaxed);
      expect(offer).toHaveLength(3);
      for (const id of offer) expect(BOON_DEFINITIONS[id].rarity).toBe("common");
    }
  });

  it("applies rarity weights across many offers (Common 3 / Rare 1 / Cursed 1)", () => {
    expect(RARITY_WEIGHTS).toEqual({ common: 3, rare: 1, cursed: 1 });
    const counts = { common: 0, rare: 0, cursed: 0 };
    let total = 0;
    for (let i = 0; i < 250; i += 1) {
      const offer = generateBoonOffer("stats-seed", `n2-${i}`, "attack", {});
      for (const id of offer) {
        counts[BOON_DEFINITIONS[id].rarity] += 1;
        total += 1;
      }
    }
    expect(total).toBe(750);
    expect(counts).toEqual({ common: 647, rare: 75, cursed: 28 });
    expect(counts.rare).toBeGreaterThan(counts.cursed * 2);
  });

  it("stays deterministic and exclusive through a full 5-pick run with >=9 eligible each offer", () => {
    let owned: OwnedBoons = {};
    const picked: BoonId[] = [];
    for (let pickIndex = 0; pickIndex < 5; pickIndex += 1) {
      const eligibleBefore = eligibleBoonIds(owned);
      expect(eligibleBefore.length).toBeGreaterThanOrEqual(9);
      const roomType: RoomType =
        pickIndex === 4 ? "elite" : (NORMAL_TYPES[pickIndex % 3] ?? "attack");
      const offer = generateBoonOffer("R9W4TC", `n${pickIndex + 1}-${pickIndex}`, roomType, owned);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
      for (const id of offer) expect(eligibleBefore).toContain(id);
      if (roomType === "elite") {
        expect(offer.some((id) => BOON_DEFINITIONS[id].rarity !== "common")).toBe(true);
      }
      const choice = offer[pickIndex % offer.length] ?? offer[0];
      if (!choice) throw new Error("empty offer");
      const cards = buildOfferCards(offer, owned);
      for (const card of cards) {
        if (card.id === choice) expect(card.nextTier).toBe(card.currentTier + 1);
        expect(card.eligible).toBe(true);
      }
      owned = pickBoon(owned, choice);
      picked.push(choice);
    }
    expect(picked).toHaveLength(5);
    expect(eligibleBoonIds(owned).length).toBeGreaterThanOrEqual(9);
  });

  it("is isolated by nodeId and deterministic for golden seeds", () => {
    const hashes = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      const offer = generateBoonOffer("H5N8VB", `n3-${i}`, "attack", {});
      hashes.add(hashValue(offer));
      expect(generateBoonOffer("H5N8VB", `n3-${i}`, "attack", {})).toEqual(offer);
    }
    expect(hashes.size).toBeGreaterThan(1);
    expect(
      ["K7M2QX", "R9W4TC", "M3PX8Z", "H5N8VB", "E2E2FA"].map((seed) => ({
        seed,
        attack: generateBoonOffer(seed, "n1-0", "attack", {}),
        elite: generateBoonOffer(seed, "n5-0", "elite", {}),
      })),
    ).toEqual([
      {
        seed: "K7M2QX",
        attack: ["hearty_stew", "shoulder_pads", "doorstop"],
        elite: ["doorstop", "twin_wick", "hot_hands"],
      },
      {
        seed: "R9W4TC",
        attack: ["skewer", "sibling_rivalry", "twin_wick"],
        elite: ["shoulder_pads", "sibling_rivalry", "long_reach"],
      },
      {
        seed: "M3PX8Z",
        attack: ["long_reach", "second_helpings", "doorstop"],
        elite: ["doorstop", "big_boots", "nanny_lantern"],
      },
      {
        seed: "H5N8VB",
        attack: ["hearty_stew", "sibling_rivalry", "sharp_wick"],
        elite: ["sharp_wick", "second_helpings", "bean_dinner"],
      },
      {
        seed: "E2E2FA",
        attack: ["second_helpings", "big_boots", "shoulder_pads"],
        elite: ["hot_hands", "doorstop", "twin_wick"],
      },
    ]);
  });
});

describe("boon cards and descriptions", () => {
  it("builds cards with tier transitions, rarity, flavor, and generated descriptions", () => {
    const card = buildBoonCard("sharp_wick", { sharp_wick: 1 });
    expect(card).toMatchObject({
      id: "sharp_wick",
      name: "Sharp Wick",
      rarity: "common",
      flavor: BOON_DEFINITIONS.sharp_wick.flavor,
      currentTier: 1,
      nextTier: 2,
      maxTier: 3,
      eligible: true,
      description: describeBoon("sharp_wick", 2),
    });
    expect(card.description).toContain("×1.30");
    expect(card.description).toContain("+30%");

    const maxed = buildBoonCard("bean_dinner", { bean_dinner: 1 });
    expect(maxed).toMatchObject({
      currentTier: 1,
      nextTier: 1,
      maxTier: 1,
      eligible: false,
      description: describeBoon("bean_dinner", 1),
    });
    expect(card.description).not.toBe(maxed.description);
  });

  it("descriptions match computed C4 numbers for every boon tier", () => {
    expect(describeBoon("sharp_wick", 1)).toBe("Lantern beam damage ×1.15 (+15%).");
    expect(describeBoon("sharp_wick", 3)).toBe("Lantern beam damage ×1.45 (+45%).");
    expect(describeBoon("hot_hands", 1)).toBe("Fire interval 0.268 s (base 0.300 s).");
    expect(describeBoon("hot_hands", 2)).toBe("Fire interval 0.242 s (base 0.300 s).");
    expect(describeBoon("hot_hands", 3)).toBe("Fire interval 0.221 s (base 0.300 s).");
    expect(describeBoon("long_reach", 2)).toBe("Beam range ×1.30 (+30%), width ×1.20 (+20%).");
    expect(describeBoon("hearty_stew", 2)).toBe(
      "+40 max HP for everyone; picking heals standing allies 20 HP.",
    );
    expect(describeBoon("second_helpings", 1)).toContain("27%");
    expect(describeBoon("second_helpings", 2)).toContain("39%");
    expect(describeBoon("big_boots", 2)).toBe("Move speed ×1.20 (+20%); collision mass ×1.60.");
    expect(describeBoon("shoulder_pads", 1)).toBe(
      "Shove force ×1.35 (+35%); shove damage ×1.50 (+50%).",
    );
    expect(describeBoon("shoulder_pads", 2)).toBe(
      "Shove force ×1.70 (+70%); shove damage ×2.00 (+100%).",
    );
    expect(describeBoon("doorstop", 2)).toBe("Braced damage ×0.60 (-40%) while braced 8+ ticks.");
    expect(describeBoon("helping_hands", 1)).toBe("Revive time 1.88 s; revived at 60% HP.");
    expect(describeBoon("helping_hands", 2)).toBe("Revive time 1.25 s; revived at 70% HP.");
    expect(describeBoon("skewer", 1)).toBe("Beams pierce 1 extra enemy.");
    expect(describeBoon("skewer", 2)).toBe("Beams pierce 2 extra enemies.");
    expect(describeBoon("nanny_lantern", 1)).toContain("35°");
    expect(describeBoon("nanny_lantern", 2)).toContain("nearest enemy");
    expect(describeBoon("twin_wick", 1)).toBe("2 beams fanned ±5° around center aim.");
    expect(describeBoon("twin_wick", 2)).toBe("3 beams fanned ±10° around center aim.");
    expect(describeBoon("bean_dinner", 1)).toContain("2.5 u");
    expect(describeBoon("sibling_rivalry", 1)).toBe(
      "Team damage ×1.30 (+30%); beams hit standing allies for 50% (never below 1 HP).",
    );
  });

  it("locks golden card/description hashes and Nanny×Twin + Sibling edge cases", () => {
    const cards = BOON_IDS.map((id) => buildBoonCard(id, {}));
    expect(cards).toHaveLength(14);
    expect(cards.every((card) => card.nextTier === 1 && card.eligible)).toBe(true);
    expect(hashValue(cards)).toBe("4c5e7bf7");

    // Nanny II × Twin II: center targets nearest enemy; beams fan 3 ways.
    const combo = computeTeamModifiers({ nanny_lantern: 2, twin_wick: 2 });
    expect(combo.nannyTier).toBe(2);
    expect(combo.beamCount).toBe(3);
    expect(describeBoon("nanny_lantern", 2)).toContain("Center aim locks");
    expect(describeBoon("twin_wick", 2)).toContain("3 beams");
    const comboCard = buildBoonCard("twin_wick", { twin_wick: 1, nanny_lantern: 2 });
    expect(comboCard).toMatchObject({ currentTier: 1, nextTier: 2 });

    // Sibling Rivalry + Sharp Wick III + Bean Dinner: max damage and friendly fire.
    const damage = computeTeamModifiers({
      sibling_rivalry: 1,
      sharp_wick: 3,
      bean_dinner: 1,
    });
    expect(damage.damageMult).toBeCloseTo(1.95, 10);
    expect(damage.friendlyFireEnabled).toBe(true);
    expect(damage.allyBeamDamagePct).toBe(0.5);
    expect(damage.beanDinner).toBe(true);
    expect(buildBoonCard("sibling_rivalry", {}).description).toContain("50%");
  });

  it("builds offer cards in offer order", () => {
    const offer = generateBoonOffer("K7M2QX", "n3-0", "elite", {});
    const cards = buildOfferCards(offer, {});
    expect(cards.map((c) => c.id)).toEqual([...offer]);
  });
});

describe("pick helpers", () => {
  it("pickBoon increments tiers up to max without mutating the input", () => {
    const start: OwnedBoons = { sharp_wick: 2 };
    const next = pickBoon(start, "sharp_wick");
    expect(next).toEqual({ sharp_wick: 3 });
    expect(start).toEqual({ sharp_wick: 2 });
    expect(pickBoon(next, "sharp_wick")).toEqual({ sharp_wick: 3 });
    expect(pickBoon({}, "bean_dinner")).toEqual({ bean_dinner: 1 });
    expect(pickBoon({}, "nanny_lantern")).toEqual({ nanny_lantern: 1 });
    expect(pickBoon({}, "sibling_rivalry")).toEqual({ sibling_rivalry: 1 });
  });

  it("applyBoonImmediate applies Hearty Stew and leaves other picks unchanged", () => {
    const actor = createCombatActor({
      id: 1,
      kind: "player",
      x: 0,
      z: 0,
      hp: 50,
      maxHp: 100,
    } as CreateActorOptions);
    const actors = [actor];
    const stew = applyBoonImmediate(actors, "hearty_stew");
    expect(stew).toEqual(applyHeartyStewPick(actors));
    expect(stew[0]).toMatchObject({ hp: 70, maxHp: 120 });
    for (const id of BOON_IDS) {
      if (id === "hearty_stew") continue;
      const result = applyBoonImmediate(actors, id);
      expect(result[0]).toMatchObject({ hp: 50, maxHp: 100 });
    }
    expect(actor).toMatchObject({ hp: 50, maxHp: 100 });
  });
});
