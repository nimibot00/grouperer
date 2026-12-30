import { ENEMY_FLAG_BITS } from "@grouperer/protocol";
import { describe, expect, it } from "vitest";
import {
  createEntityPose,
  ENEMY_CAPACITY,
  enemyKindIndex,
  enemyProfile,
  hpBarColor,
  PROJECTILE_CAPACITY,
  writeEnemyPose,
  writeProjectilePose,
} from "../src/game/entityPose.js";

describe("entity pool helpers", () => {
  it("covers four enemies, two elites and the boss with stable caps", () => {
    expect(ENEMY_CAPACITY).toBe(40);
    expect(PROJECTILE_CAPACITY).toBe(64);
    for (let kind = 1; kind <= 7; kind += 1) {
      expect(enemyKindIndex(kind)).toBe(kind - 1);
      expect(enemyProfile(kind).name.length).toBeGreaterThan(2);
    }
    expect(enemyKindIndex(0)).toBeNull();
    expect(enemyKindIndex(8)).toBeNull();
    expect(enemyKindIndex(1.5)).toBeNull();
    expect(enemyProfile(99).name).toBe("Gloomling");
  });

  it("writes enemy transforms with launched and stunned status cues", () => {
    const pose = createEntityPose();
    writeEnemyPose(pose, 1, 2, -3, 1, 0, 0, 1000);
    const baseY = pose.y;
    expect(pose.x).toBe(2);
    expect(pose.z).toBe(-3);
    expect(pose.rotY).toBeCloseTo(Math.PI / 2);
    expect(pose.sx).toBe(1);
    expect(pose.rotX).toBe(0);

    writeEnemyPose(pose, 1, 2, -3, 1, 0, ENEMY_FLAG_BITS.launched, 1000);
    expect(pose.y).toBeGreaterThan(baseY + 0.4);
    expect(Math.abs(pose.rotX)).toBeGreaterThan(0);

    writeEnemyPose(pose, 1, 2, -3, 1, 0, ENEMY_FLAG_BITS.stunned, 1000);
    expect(pose.y).toBeLessThan(baseY);
    expect(pose.sy).toBeLessThan(0.8);

    writeEnemyPose(pose, 7, 0, 0, 0, -1, 0, 0);
    expect(pose.sy).toBeGreaterThan(1);
  });

  it("colors HP bars by ratio and status", () => {
    expect(hpBarColor(0.8, 0)).toBe("#6fe08a");
    expect(hpBarColor(0.4, 0)).toBe("#f6c453");
    expect(hpBarColor(0.1, 0)).toBe("#ff6b6b");
    expect(hpBarColor(0.8, ENEMY_FLAG_BITS.invulnerable)).toBe("#9fb6d6");
    expect(hpBarColor(0.8, ENEMY_FLAG_BITS.stunned)).toBe("#b794f4");
  });

  it("writes pooled orb poses for all projectile kinds", () => {
    const pose = createEntityPose();
    writeProjectilePose(pose, 1, 1, 2, 500);
    expect(pose.x).toBe(1);
    expect(pose.z).toBe(2);
    expect(pose.y).toBeGreaterThan(0.5);
    expect(pose.sx).toBeGreaterThan(0);
    writeProjectilePose(pose, 2, 1, 2, 500);
    expect(pose.sx).toBeGreaterThan(1);
    writeProjectilePose(pose, 99, 0, 0, 0);
    expect(Number.isFinite(pose.sx)).toBe(true);
  });
});
