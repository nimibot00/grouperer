import type { CombatActor } from "../actors.js";
import type { RoomType } from "../generators/map.js";
import { rngForStream } from "../rng.js";
import type { BoonId, BoonRarity, OwnedBoons } from "./boons.js";
import {
  applyHeartyStewPick,
  BOON_DEFINITIONS,
  BOON_IDS,
  BOON_OFFER_COUNT,
  computeTeamModifiers,
  RARITY_WEIGHTS,
} from "./boons.js";

export interface BoonCard {
  readonly id: BoonId;
  readonly name: string;
  readonly rarity: BoonRarity;
  readonly flavor: string;
  readonly currentTier: number;
  readonly nextTier: number;
  readonly maxTier: number;
  readonly eligible: boolean;
  readonly description: string;
}

const OFFER_ROOM_TYPES: readonly RoomType[] = ["attack", "defend", "puzzle", "elite", "boss"];

function ownedTier(owned: OwnedBoons, id: BoonId): number {
  const raw = owned[id] ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(BOON_DEFINITIONS[id].maxTier, Math.floor(raw)));
}

function clampTier(id: BoonId, tier: number): number {
  if (!Number.isFinite(tier)) return 1;
  return Math.max(0, Math.min(BOON_DEFINITIONS[id].maxTier, Math.floor(tier)));
}

function fixed(value: number, digits = 2): string {
  return value.toFixed(digits);
}

function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

/**
 * Generated description for a boon at `tier` (values derived from
 * `computeTeamModifiers` so card text always matches gameplay numbers; C4).
 */
export function describeBoon(id: BoonId, tier: number): string {
  const t = clampTier(id, tier);
  const mods = computeTeamModifiers({ [id]: t });
  switch (id) {
    case "sharp_wick":
      return `Lantern beam damage ×${fixed(mods.damageMult)} (+${percent(mods.damageMult - 1)}).`;
    case "hot_hands":
      return `Fire interval ${fixed(mods.fireInterval, 3)} s (base 0.300 s).`;
    case "long_reach":
      return `Beam range ×${fixed(mods.rangeMult)} (+${percent(mods.rangeMult - 1)}), width ×${fixed(mods.widthMult)} (+${percent(mods.widthMult - 1)}).`;
    case "hearty_stew":
      return `+${mods.bonusMaxHp} max HP for everyone; picking heals standing allies 20 HP.`;
    case "second_helpings":
      return `Room-clear heal ${percent(mods.roomClearHealPct)} of max HP.`;
    case "big_boots":
      return `Move speed ×${fixed(mods.moveSpeedMult)} (+${percent(mods.moveSpeedMult - 1)}); collision mass ×${fixed(mods.massMult)}.`;
    case "shoulder_pads":
      return `Shove force ×${fixed(mods.shoveForceMult)} (+${percent(mods.shoveForceMult - 1)}); shove damage ×${fixed(mods.shoveDamageMult)} (+${percent(mods.shoveDamageMult - 1)}).`;
    case "doorstop":
      return `Braced damage ×${fixed(mods.bracedDamageTakenMult)} (-${percent(1 - mods.bracedDamageTakenMult)}) while braced 8+ ticks.`;
    case "helping_hands":
      return `Revive time ${fixed(2.5 * mods.reviveTimeMult)} s; revived at ${percent(mods.reviveHpPct)} HP.`;
    case "skewer":
      return `Beams pierce ${mods.pierce} extra ${mods.pierce === 1 ? "enemy" : "enemies"}.`;
    case "nanny_lantern":
      return mods.nannyTier >= 2
        ? "Center aim locks onto the nearest enemy in beam range before Twin Wick spread."
        : "Center aim bends up to 35° toward the nearest enemy within 4 u of the beam.";
    case "twin_wick":
      return `${mods.beamCount} beams fanned ±${5 * (mods.beamCount - 1)}° around center aim.`;
    case "bean_dinner":
      return "On dash: a 2.5 u puff knocks nearby actors back at 7 u/s (no damage).";
    case "sibling_rivalry":
      return `Team damage ×${fixed(mods.damageMult)} (+${percent(mods.damageMult - 1)}); beams hit standing allies for ${percent(mods.allyBeamDamagePct)} (never below 1 HP).`;
  }
}

/** Build the reward card for a boon given current owned tiers. */
export function buildBoonCard(id: BoonId, owned: OwnedBoons): BoonCard {
  const definition = BOON_DEFINITIONS[id];
  const currentTier = ownedTier(owned, id);
  const nextTier = Math.min(definition.maxTier, currentTier + 1);
  return {
    id,
    name: definition.name,
    rarity: definition.rarity,
    flavor: definition.flavor,
    currentTier,
    nextTier,
    maxTier: definition.maxTier,
    eligible: currentTier < definition.maxTier,
    description: describeBoon(id, nextTier),
  };
}

/** Eligible boons with tiers below max (never offers max-tier boons). */
export function eligibleBoonIds(owned: OwnedBoons): BoonId[] {
  return BOON_IDS.filter((id) => ownedTier(owned, id) < BOON_DEFINITIONS[id].maxTier);
}

/**
 * Seeded reward offer (C4): 3 distinct eligible boons drawn with rarity weights
 * Common 3 / Rare 1 / Cursed 1 without replacement on stream `reward` for `nodeId`.
 * Elite rooms guarantee at least one non-common when any eligible non-common exists
 * (replacing the last selected Common with a uniform seeded pick). Boss rooms and
 * rooms with no eligible boons return an empty offer.
 */
export function generateBoonOffer(
  runSeed: string,
  nodeId: string,
  roomType: RoomType,
  ownedBoons: OwnedBoons,
): readonly BoonId[] {
  if (!OFFER_ROOM_TYPES.includes(roomType)) {
    throw new RangeError(`unknown room type for reward offer: ${String(roomType)}`);
  }
  if (roomType === "boss") return Object.freeze([]);
  const eligible = eligibleBoonIds(ownedBoons);
  if (eligible.length === 0) return Object.freeze([]);
  const rng = rngForStream(runSeed, "reward", nodeId);
  let pool = [...eligible];
  const picked: BoonId[] = [];
  const count = Math.min(BOON_OFFER_COUNT, pool.length);
  for (let i = 0; i < count; i += 1) {
    const choice = rng.weightedPick(pool, (id) => RARITY_WEIGHTS[BOON_DEFINITIONS[id].rarity]);
    picked.push(choice);
    pool = pool.filter((id) => id !== choice);
  }
  if (roomType === "elite" && picked.some((id) => BOON_DEFINITIONS[id].rarity === "common")) {
    const hasNonCommon = picked.some((id) => BOON_DEFINITIONS[id].rarity !== "common");
    if (!hasNonCommon) {
      const nonCommons = eligible.filter((id) => BOON_DEFINITIONS[id].rarity !== "common");
      if (nonCommons.length > 0) {
        picked[picked.length - 1] = rng.pick(nonCommons);
      }
    }
  }
  return Object.freeze(picked);
}

/** Increment a picked boon's tier (clamped at maxTier) and return a new owned map. */
export function pickBoon(owned: OwnedBoons, id: BoonId): OwnedBoons {
  const definition = BOON_DEFINITIONS[id];
  const nextTier = Math.min(definition.maxTier, ownedTier(owned, id) + 1);
  return Object.freeze({ ...owned, [id]: nextTier });
}

/**
 * Immediate boon pick effects called only when a reward resolves (C4):
 * Hearty Stew increases every player's max HP by 20 and heals standing players 20.
 */
export function applyBoonImmediate(actors: readonly CombatActor[], boonId: BoonId): CombatActor[] {
  const sorted = [...actors].sort((a, b) => a.id - b.id);
  if (boonId === "hearty_stew") return applyHeartyStewPick(sorted);
  return sorted;
}

/** Convenience: all eligible card definitions for a reward offer. */
export function buildOfferCards(offer: readonly BoonId[], ownedBoons: OwnedBoons): BoonCard[] {
  return offer.map((id) => buildBoonCard(id, ownedBoons));
}
