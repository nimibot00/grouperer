import type { CombatActor } from "../actors.js";
import {
  BASE_FIRE_INTERVAL,
  BASE_REVIVE_TIME_SEC,
  BASE_ROOM_CLEAR_HEAL_PCT,
  DOORSTOP_REDUCTION_PER_TIER,
} from "../balance.js";
import type { TeamModifiers } from "./modifiers.js";

export type BoonRarity = "common" | "rare" | "cursed";

export type BoonId =
  | "sharp_wick"
  | "hot_hands"
  | "long_reach"
  | "hearty_stew"
  | "second_helpings"
  | "big_boots"
  | "shoulder_pads"
  | "doorstop"
  | "helping_hands"
  | "skewer"
  | "nanny_lantern"
  | "twin_wick"
  | "bean_dinner"
  | "sibling_rivalry";

export interface BoonDefinition {
  readonly id: BoonId;
  readonly name: string;
  readonly rarity: BoonRarity;
  readonly maxTier: number;
  readonly flavor: string;
}

/** 14 boons: 10 Common, 3 Rare, 1 Cursed (C4 section 2). */
export const BOON_DEFINITIONS: Readonly<Record<BoonId, BoonDefinition>> = Object.freeze({
  sharp_wick: {
    id: "sharp_wick",
    name: "Sharp Wick",
    rarity: "common",
    maxTier: 3,
    flavor: "A trimmer wick burns hotter.",
  },
  hot_hands: {
    id: "hot_hands",
    name: "Hot Hands",
    rarity: "common",
    maxTier: 3,
    flavor: "Faster trigger, faster lantern.",
  },
  long_reach: {
    id: "long_reach",
    name: "Long Reach",
    rarity: "common",
    maxTier: 2,
    flavor: "A wider, longer beam of light.",
  },
  hearty_stew: {
    id: "hearty_stew",
    name: "Hearty Stew",
    rarity: "common",
    maxTier: 3,
    flavor: "Warm bellies, sturdier lanterns.",
  },
  second_helpings: {
    id: "second_helpings",
    name: "Second Helpings",
    rarity: "common",
    maxTier: 2,
    flavor: "More relief after every room.",
  },
  big_boots: {
    id: "big_boots",
    name: "Big Boots",
    rarity: "common",
    maxTier: 2,
    flavor: "Harder to move, quicker on your feet.",
  },
  shoulder_pads: {
    id: "shoulder_pads",
    name: "Shoulder Pads",
    rarity: "common",
    maxTier: 2,
    flavor: "Shove trouble clear with authority.",
  },
  doorstop: {
    id: "doorstop",
    name: "Doorstop",
    rarity: "common",
    maxTier: 2,
    flavor: "Stand your ground and take less.",
  },
  helping_hands: {
    id: "helping_hands",
    name: "Helping Hands",
    rarity: "common",
    maxTier: 2,
    flavor: "Get friends back on their feet sooner.",
  },
  skewer: {
    id: "skewer",
    name: "Skewer",
    rarity: "common",
    maxTier: 2,
    flavor: "Lantern beams pierce through.",
  },
  nanny_lantern: {
    id: "nanny_lantern",
    name: "Nanny Lantern",
    rarity: "rare",
    maxTier: 2,
    flavor: "The lantern gently points the way.",
  },
  twin_wick: {
    id: "twin_wick",
    name: "Twin Wick",
    rarity: "rare",
    maxTier: 2,
    flavor: "One flame, more beams.",
  },
  bean_dinner: {
    id: "bean_dinner",
    name: "Bean Dinner",
    rarity: "rare",
    maxTier: 1,
    flavor: "A hearty puff clears the room.",
  },
  sibling_rivalry: {
    id: "sibling_rivalry",
    name: "Sibling Rivalry",
    rarity: "cursed",
    maxTier: 1,
    flavor: "Brighter beams, sharper elbows.",
  },
});

export const BOON_IDS = Object.keys(BOON_DEFINITIONS) as BoonId[];

/** Rarity weights for reward offers (C4 section 1). */
export const RARITY_WEIGHTS: Readonly<Record<BoonRarity, number>> = Object.freeze({
  common: 3,
  rare: 1,
  cursed: 1,
});

export const BOON_OFFER_COUNT = 3;
export const BOON_PICK_MAX = 5;
export const BOON_IMMEDIATE_HP_PER_PICK = 20;
export const HEARTY_STEW_HP_PER_TIER = 20;
export const BOON_RARITIES: readonly BoonRarity[] = ["common", "rare", "cursed"];

export type OwnedBoons = Readonly<Partial<Record<BoonId, number>>>;

function tierOf(owned: OwnedBoons, id: BoonId): number {
  const raw = owned[id] ?? 0;
  if (!Number.isFinite(raw)) return 0;
  const tier = Math.floor(raw);
  if (tier <= 0) return 0;
  return Math.min(BOON_DEFINITIONS[id].maxTier, tier);
}

function clampTier(value: number): 0 | 1 | 2 {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= 1) return 1;
  return 2;
}

/**
 * Pure single source of truth for all boon-derived gameplay values (C4).
 * Tiers are clamped to [0, maxTier]; unknown keys are ignored; the returned object is frozen.
 */
export function computeTeamModifiers(owned: OwnedBoons): Readonly<TeamModifiers> {
  const sharpWick = tierOf(owned, "sharp_wick");
  const hotHands = tierOf(owned, "hot_hands");
  const longReach = tierOf(owned, "long_reach");
  const heartyStew = tierOf(owned, "hearty_stew");
  const secondHelpings = tierOf(owned, "second_helpings");
  const bigBoots = tierOf(owned, "big_boots");
  const shoulderPads = tierOf(owned, "shoulder_pads");
  const doorstop = tierOf(owned, "doorstop");
  const helpingHands = tierOf(owned, "helping_hands");
  const skewer = tierOf(owned, "skewer");
  const nanny = tierOf(owned, "nanny_lantern");
  const twinWick = tierOf(owned, "twin_wick");
  const beanDinner = tierOf(owned, "bean_dinner");
  const sibling = tierOf(owned, "sibling_rivalry");

  return Object.freeze({
    damageMult: 1 + 0.15 * sharpWick + 0.2 * beanDinner + 0.3 * sibling,
    fireInterval: BASE_FIRE_INTERVAL / (1 + 0.12 * hotHands),
    rangeMult: 1 + 0.15 * longReach,
    widthMult: 1 + 0.1 * longReach,
    beamCount: 1 + twinWick,
    pierce: skewer,
    nannyTier: clampTier(nanny),
    friendlyFireEnabled: sibling > 0,
    allyBeamDamagePct: sibling > 0 ? 0.5 : 0,
    bonusMaxHp: HEARTY_STEW_HP_PER_TIER * heartyStew,
    roomClearHealPct: BASE_ROOM_CLEAR_HEAL_PCT + 0.12 * secondHelpings,
    moveSpeedMult: 1 + 0.1 * bigBoots,
    massMult: 1 + 0.3 * bigBoots,
    shoveForceMult: 1 + 0.35 * shoulderPads,
    shoveDamageMult: 1 + 0.5 * shoulderPads,
    bracedDamageTakenMult: 1 - DOORSTOP_REDUCTION_PER_TIER * doorstop,
    reviveTimeMult: 1 - 0.25 * helpingHands,
    reviveHpPct: 0.5 + 0.1 * helpingHands,
    beanDinner: beanDinner > 0,
  });
}

/** Boons whose tier is below their max tier (eligible for reward offers). */
export function eligibleBoons(owned: OwnedBoons): BoonId[] {
  return BOON_IDS.filter((id) => tierOf(owned, id) < BOON_DEFINITIONS[id].maxTier);
}

/** Boons currently owned at tier >= 1. */
export function ownedBoonList(owned: OwnedBoons): { id: BoonId; tier: number }[] {
  return BOON_IDS.flatMap((id) => {
    const tier = tierOf(owned, id);
    return tier > 0 ? [{ id, tier }] : [];
  });
}

/**
 * Immediate Hearty Stew pick effect (C4): called only when a reward resolves.
 * Every player's maxHp increases by 20; every standing player heals 20 capped at maxHp;
 * downed/out players keep their current HP.
 */
export function applyHeartyStewPick(actors: readonly CombatActor[]): CombatActor[] {
  return [...actors]
    .sort((a, b) => a.id - b.id)
    .map((actor) => {
      if (actor.faction !== "player") return actor;
      const maxHp = actor.maxHp + BOON_IMMEDIATE_HP_PER_PICK;
      const hp =
        actor.status === "up" ? Math.min(maxHp, actor.hp + BOON_IMMEDIATE_HP_PER_PICK) : actor.hp;
      return { ...actor, maxHp, hp };
    });
}

/** Revive channel time in ticks for the given modifiers (round half up). */
export function reviveTicksFor(modifiers: Pick<TeamModifiers, "reviveTimeMult">): number {
  return Math.max(1, Math.round(BASE_REVIVE_TIME_SEC * modifiers.reviveTimeMult * 20));
}
