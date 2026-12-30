export type BoonRarity = "common" | "rare" | "cursed";

export interface BoonMeta {
  readonly id: string;
  readonly name: string;
  readonly rarity: BoonRarity;
  readonly maxTier: number;
  readonly flavor: string;
}

/**
 * Client display metadata for the 14 shared boons (C4). Gameplay numbers arrive in
 * reward vote descriptions from the authoritative snapshot; the web app never imports
 * server game content.
 */
export const BOON_META: Readonly<Record<string, BoonMeta>> = Object.freeze({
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

export const BOON_LIST: readonly BoonMeta[] = Object.freeze(Object.values(BOON_META));

export function boonMeta(id: string): BoonMeta {
  return (
    BOON_META[id] ?? {
      id,
      name: id.replace(/_/g, " "),
      rarity: "common",
      maxTier: 3,
      flavor: "",
    }
  );
}

export const RARITY_LABEL: Readonly<Record<BoonRarity, string>> = {
  common: "Common",
  rare: "Rare",
  cursed: "Cursed",
};

export const RARITY_CLASS: Readonly<Record<BoonRarity, string>> = {
  common: "border-slate-500/70 text-parchment-100",
  rare: "border-sky-400/80 text-sky-200",
  cursed: "border-fuchsia-400/80 text-fuchsia-200",
};
