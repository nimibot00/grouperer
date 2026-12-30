#!/usr/bin/env node
// Short bot-driven load smoke for CI: multiple 4-player rooms at 20 Hz in-process.
import { performance } from "node:perf_hooks";
import { makeSeedFromBase, runHeadlessRun } from "../packages/game/dist/index.js";

const runs = Number.parseInt(process.env.LOAD_SMOKE_RUNS ?? "4", 10);
const tickBudget = Number.parseInt(process.env.LOAD_SMOKE_TICKS ?? "6000", 10);
if (!Number.isInteger(runs) || runs < 1) throw new Error("LOAD_SMOKE_RUNS must be >= 1");
if (!Number.isInteger(tickBudget) || tickBudget < 1)
  throw new Error("LOAD_SMOKE_TICKS must be >= 1");

const started = performance.now();
const failures = [];
let maxFrameBytes = 0;
let maxEnemies = 0;
let maxProjectiles = 0;
let totalTicks = 0;
for (let index = 0; index < runs; index += 1) {
  const seed = makeSeedFromBase("SMOKE2", index);
  const report = runHeadlessRun({
    seed,
    playerCount: 4,
    policies: "team",
    tickBudget,
    mapVotePolicy: "attack-first",
    rewardVotePolicy: "utility",
  });
  totalTicks += report.totalTicks;
  maxFrameBytes = Math.max(maxFrameBytes, report.frameStats.maxBytes);
  maxEnemies = Math.max(maxEnemies, report.peakEnemies);
  maxProjectiles = Math.max(maxProjectiles, report.peakProjectiles);
  if (report.invariantViolations.length > 0) {
    failures.push(`seed ${seed}: ${report.invariantViolations.join("; ")}`);
  }
  if (report.frameStats.maxBytes > 6144) {
    failures.push(`seed ${seed}: frame ${report.frameStats.maxBytes} bytes > 6144`);
  }
}
const elapsedMs = Math.round(performance.now() - started);
if (failures.length > 0) {
  console.error("Load smoke failed:");
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(
  `Load smoke OK: ${runs} runs x 4 players, ${totalTicks} ticks simulated in ${elapsedMs} ms, ` +
    `max frame ${maxFrameBytes} bytes, peak enemies ${maxEnemies}, peak projectiles ${maxProjectiles}.`,
);
