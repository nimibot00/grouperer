import { describe, expect, it } from "vitest";
import {
  applyDamage,
  applyOrbContact,
  createCombatActor,
  PLAYER_HIT_IFRAMES_TICKS,
  roundHalfUp,
} from "../src/index.js";

const player = (
  patch: Parameters<typeof createCombatActor>[0] extends infer O ? Partial<O> : never = {},
) => createCombatActor({ id: 1, kind: "player", x: 0, z: 0, ...patch });
const gloomling = (patch: Partial<Parameters<typeof createCombatActor>[0]> = {}) =>
  createCombatActor({ id: 100, kind: "gloomling", x: 1, z: 0, ...patch });

describe("roundHalfUp", () => {
  it("rounds halves up", () => {
    expect(roundHalfUp(0.5)).toBe(1);
    expect(roundHalfUp(11.5)).toBe(12);
    expect(roundHalfUp(11.2)).toBe(11);
    expect(roundHalfUp(0)).toBe(0);
  });
});

describe("applyDamage", () => {
  it("damages enemies, kills at 0, and never grants enemy i-frames", () => {
    const enemy = gloomling();
    const hit = applyDamage(enemy, { rawDamage: 12, source: "enemy" });
    expect(hit.target.hp).toBe(18);
    expect(hit.target.invulnerableTicks).toBe(0);
    expect(hit.outcome).toMatchObject({ applied: 12, downed: false });

    const lethal = applyDamage({ ...hit.target, hp: 5 }, { rawDamage: 12, source: "enemy" });
    expect(lethal.target.hp).toBe(0);
    expect(lethal.target.status).toBe("dead");
    expect(lethal.target.solid).toBe(false);
    expect(lethal.outcome).toMatchObject({ applied: 5, downed: true });
  });

  it("downs a player at 0 HP, keeps them solid, clears brace and grants 7 hit i-frames", () => {
    const hurt = player({ hp: 10, braceTicks: 9 });
    const result = applyDamage(hurt, { rawDamage: 12, source: "enemy" });
    expect(result.target.hp).toBe(0);
    expect(result.target.status).toBe("downed");
    expect(result.target.solid).toBe(true);
    expect(result.target.braceTicks).toBe(0);
    expect(result.target.invulnerableTicks).toBe(PLAYER_HIT_IFRAMES_TICKS);
    expect(result.outcome).toMatchObject({ applied: 10, downed: true });

    const again = applyDamage(result.target, { rawDamage: 50, source: "enemy" });
    expect(again.target).toBe(result.target);
    expect(again.outcome.immune).toBe(true);
    expect(again.outcome.applied).toBe(0);
  });

  it("blocks hits during invulnerability and grants i-frames only on positive damage", () => {
    const target = player({ hp: 50, invulnerableTicks: 3 });
    const blocked = applyDamage(target, { rawDamage: 12, source: "enemy" });
    expect(blocked.target).toBe(target);
    expect(blocked.outcome).toMatchObject({
      applied: 0,
      blockedByInvulnerability: true,
      immune: false,
    });

    const hit = applyDamage(player({ hp: 50 }), { rawDamage: 12, source: "enemy" });
    expect(hit.target.hp).toBe(38);
    expect(hit.target.invulnerableTicks).toBe(PLAYER_HIT_IFRAMES_TICKS);
    const second = applyDamage(hit.target, { rawDamage: 12, source: "enemy" });
    expect(second.outcome.blockedByInvulnerability).toBe(true);
    expect(second.target.hp).toBe(38);
  });

  it("treats out and dead actors as immune", () => {
    const out = player({ status: "out" });
    expect(out.solid).toBe(false);
    expect(applyDamage(out, { rawDamage: 10, source: "enemy" }).outcome.immune).toBe(true);
    const dead = gloomling({ hp: 0, status: "dead" });
    expect(applyDamage(dead, { rawDamage: 10, source: "enemy" }).outcome.immune).toBe(true);
  });

  it("reports Doorstop absorbed damage on the outcome (B-026)", () => {
    const braced = player({ braceTicks: 8 });
    const tier1 = applyDamage(braced, { rawDamage: 20, source: "enemy", doorstopTier: 1 });
    expect(tier1.outcome.applied).toBe(16);
    expect(tier1.outcome).toMatchObject({ doorstopBlocked: 4 });
    const tier2 = applyDamage(braced, { rawDamage: 20, source: "enemy", doorstopTier: 2 });
    expect(tier2.outcome).toMatchObject({ applied: 12, doorstopBlocked: 8 });
    expect(
      applyDamage(player({ braceTicks: 7 }), { rawDamage: 20, source: "enemy", doorstopTier: 2 })
        .outcome.doorstopBlocked,
    ).toBe(0);
    expect(
      applyDamage(braced, { rawDamage: 20, source: "enemy", doorstopTier: 0 }).outcome
        .doorstopBlocked,
    ).toBe(0);
    expect(
      applyDamage(gloomling({ braceTicks: 8 }), { rawDamage: 20, source: "enemy", doorstopTier: 2 })
        .outcome.doorstopBlocked,
    ).toBe(0);
  });

  it("applies Doorstop only to braced players (>= 8 brace ticks)", () => {
    const raw = { rawDamage: 20, source: "enemy" as const };
    expect(
      applyDamage(player({ braceTicks: 8 }), { ...raw, doorstopTier: 1 }).outcome.applied,
    ).toBe(16);
    expect(
      applyDamage(player({ braceTicks: 8 }), { ...raw, doorstopTier: 2 }).outcome.applied,
    ).toBe(12);
    expect(
      applyDamage(player({ braceTicks: 7 }), { ...raw, doorstopTier: 2 }).outcome.applied,
    ).toBe(20);
    expect(
      applyDamage(player({ braceTicks: 8 }), { ...raw, doorstopTier: 0 }).outcome.applied,
    ).toBe(20);
    expect(
      applyDamage(player({ braceTicks: 8 }), { rawDamage: 14, source: "enemy", doorstopTier: 1 })
        .outcome.applied,
    ).toBe(11);
    // Heavy enemies ignore Doorstop.
    expect(
      applyDamage(gloomling({ braceTicks: 8 }), { ...raw, doorstopTier: 2 }).outcome.applied,
    ).toBe(20);
  });

  it("reduces ally beam damage to 50%, applies Doorstop, and clamps at 1 HP", () => {
    const hit = applyDamage(player({ hp: 50 }), { rawDamage: 20, source: "ally_beam" });
    expect(hit.target.hp).toBe(40);
    expect(hit.outcome.applied).toBe(10);
    expect(hit.outcome.allyClamped).toBe(false);

    const withDoorstop = applyDamage(player({ hp: 50, braceTicks: 8 }), {
      rawDamage: 20,
      source: "ally_beam",
      doorstopTier: 1,
    });
    expect(withDoorstop.outcome.applied).toBe(8);

    const low = applyDamage(player({ hp: 5 }), { rawDamage: 40, source: "ally_beam" });
    expect(low.target.hp).toBe(1);
    expect(low.target.status).toBe("up");
    expect(low.outcome).toMatchObject({ applied: 4, allyClamped: true, downed: false });

    const atOne = applyDamage(player({ hp: 1 }), { rawDamage: 40, source: "ally_beam" });
    expect(atOne.target.hp).toBe(1);
    expect(atOne.target.invulnerableTicks).toBe(0);
    expect(atOne.outcome).toMatchObject({ applied: 0, allyClamped: true, immune: false });
  });

  it("never applies ally damage to downed or out allies", () => {
    const downed = player({ status: "downed", hp: 0 });
    expect(applyDamage(downed, { rawDamage: 100, source: "ally_beam" }).outcome.immune).toBe(true);
    const out = player({ status: "out", hp: 0 });
    expect(applyDamage(out, { rawDamage: 100, source: "ally_beam" }).outcome.immune).toBe(true);
  });
});

describe("applyOrbContact", () => {
  it("is consumed by a standing player and deals damage", () => {
    const target = player({ hp: 100 });
    const result = applyOrbContact(target, 12);
    expect(result.consumed).toBe(true);
    expect(result.target.hp).toBe(88);
    expect(result.target.invulnerableTicks).toBe(PLAYER_HIT_IFRAMES_TICKS);
    expect(result.outcome?.applied).toBe(12);
  });

  it("is consumed for 0 damage while invulnerable (dash i-frames)", () => {
    const target = player({ hp: 100, invulnerableTicks: 5 });
    const result = applyOrbContact(target, 12);
    expect(result.consumed).toBe(true);
    expect(result.target.hp).toBe(100);
    expect(result.target.invulnerableTicks).toBe(5);
    expect(result.outcome).toMatchObject({ applied: 0, blockedByInvulnerability: true });
  });

  it("passes through downed and out players, and ignores enemies", () => {
    expect(applyOrbContact(player({ status: "downed", hp: 0 }), 12).consumed).toBe(false);
    expect(applyOrbContact(player({ status: "out", hp: 0 }), 12).consumed).toBe(false);
    expect(applyOrbContact(gloomling(), 12).consumed).toBe(false);
  });
});
