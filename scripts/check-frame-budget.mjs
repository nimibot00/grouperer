#!/usr/bin/env node
// Enforces the 6 KB worst-case/wire frame budget with a deterministic headless 4-player run.
import { runHeadlessRun } from "../packages/game/dist/index.js";

const MAX_FRAME_BYTES = 6144;
const report = runHeadlessRun({
  seed: "K7M2QX",
  playerCount: 4,
  policies: "team",
  tickBudget: 60_000,
  mapVotePolicy: "attack-first",
  rewardVotePolicy: "utility",
});
const failures = [];
if (report.frameStats.maxBytes > MAX_FRAME_BYTES) {
  failures.push(
    `max frame ${report.frameStats.maxBytes} bytes > ${MAX_FRAME_BYTES} (C7 6 KB budget)`,
  );
}
if (report.invariantViolations.length > 0) {
  failures.push(`invariant violations: ${report.invariantViolations.join("; ")}`);
}
if (report.frameStats.samples === 0) failures.push("no frames sampled");
if (failures.length > 0) {
  console.error("Frame budget check failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(
  `Frame budget OK: max ${report.frameStats.maxBytes} bytes (limit ${MAX_FRAME_BYTES}), ` +
    `enemies ${report.frameStats.maxEnemies}, projectiles ${report.frameStats.maxProjectiles}.`,
);
