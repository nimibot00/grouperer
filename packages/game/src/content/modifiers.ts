/**
 * Team-wide boon modifiers (C4 section 3). All gameplay reads these values instead of
 * checking boon ids directly. Built from owned boon tiers in the content module (F-018).
 */
import { BASE_ROOM_CLEAR_HEAL_PCT } from "../balance.js";

export interface TeamModifiers {
  readonly damageMult: number;
  readonly fireInterval: number;
  readonly rangeMult: number;
  readonly widthMult: number;
  readonly beamCount: number;
  readonly pierce: number;
  readonly nannyTier: 0 | 1 | 2;
  readonly friendlyFireEnabled: boolean;
  readonly allyBeamDamagePct: number;
  readonly bonusMaxHp: number;
  readonly roomClearHealPct: number;
  readonly moveSpeedMult: number;
  readonly massMult: number;
  readonly shoveForceMult: number;
  readonly shoveDamageMult: number;
  readonly bracedDamageTakenMult: number;
  readonly reviveTimeMult: number;
  readonly reviveHpPct: number;
  readonly beanDinner: boolean;
}

/** Neutral modifiers with no boons owned. */
export const NEUTRAL_TEAM_MODIFIERS: Readonly<TeamModifiers> = Object.freeze({
  damageMult: 1,
  fireInterval: 0.3,
  rangeMult: 1,
  widthMult: 1,
  beamCount: 1,
  pierce: 0,
  nannyTier: 0 as const,
  friendlyFireEnabled: false,
  allyBeamDamagePct: 0,
  bonusMaxHp: 0,
  roomClearHealPct: BASE_ROOM_CLEAR_HEAL_PCT,
  moveSpeedMult: 1,
  massMult: 1,
  shoveForceMult: 1,
  shoveDamageMult: 1,
  bracedDamageTakenMult: 1,
  reviveTimeMult: 1,
  reviveHpPct: 0.5,
  beanDinner: false,
});

/** Modifiers subset consumed by the lantern hitscan volley. */
export type BeamModifiers = Pick<
  TeamModifiers,
  | "damageMult"
  | "rangeMult"
  | "widthMult"
  | "beamCount"
  | "pierce"
  | "nannyTier"
  | "friendlyFireEnabled"
  | "allyBeamDamagePct"
  | "bracedDamageTakenMult"
>;
