#!/usr/bin/env node
import { makeSeedFromBase, runHeadlessRun } from "../packages/game/dist/index.js";

function parseArgs(argv) {
  const options = {
    runs: 20,
    players: 2,
    seed: "",
    policy: "team",
    tickBudget: 120000,
    json: false,
    verbose: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--json") options.json = true;
    else if (arg === "--verbose") options.verbose = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--runs") options.runs = Number.parseInt(argv[++i] ?? "", 10);
    else if (arg === "--players") options.players = Number.parseInt(argv[++i] ?? "", 10);
    else if (arg === "--seed") options.seed = argv[++i] ?? "";
    else if (arg === "--policy") options.policy = argv[++i] ?? "";
    else if (arg === "--tick-budget") options.tickBudget = Number.parseInt(argv[++i] ?? "", 10);
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(
    `Usage: pnpm bots -- [--runs N] [--players 1|2|3|4] [--seed SEED] [--policy team|fighter|idle] [--tick-budget N] [--json] [--verbose]`,
  );
  process.exit(0);
}
if (!Number.isInteger(options.runs) || options.runs < 1) throw new Error("--runs must be >= 1");
if (![1, 2, 3, 4].includes(options.players)) throw new Error("--players must be 1-4");
if (!["team", "fighter", "idle"].includes(options.policy)) {
  throw new Error("--policy must be team, fighter, or idle");
}
if (!Number.isInteger(options.tickBudget) || options.tickBudget < 1) {
  throw new Error("--tick-budget must be >= 1");
}

const baseSeed = options.seed || "K7M2QX";
const policies = Array.from({ length: options.players }, () => options.policy);
const reports = [];
for (let index = 0; index < options.runs; index += 1) {
  const seed =
    options.seed && options.runs === 1 ? options.seed : makeSeedFromBase(baseSeed, index);
  const report = runHeadlessRun({
    seed,
    playerCount: options.players,
    policies,
    tickBudget: options.tickBudget,
  });
  reports.push({ seed, report });
}

const outcomes = { victory: 0, defeat: 0, timeout: 0 };
const reasons = {};
const awards = {};
const roomTypes = {};
let totalTicks = 0;
let totalDurationMs = 0;
let totalRoomsCleared = 0;
let maxFrameBytes = 0;
let maxEnemies = 0;
let maxProjectiles = 0;
let invariantRuns = 0;
let violationCount = 0;
for (const { report } of reports) {
  outcomes[report.outcome] += 1;
  reasons[report.reason] = (reasons[report.reason] ?? 0) + 1;
  totalTicks += report.totalTicks;
  totalDurationMs += report.durationMs;
  totalRoomsCleared += report.roomsCleared;
  maxFrameBytes = Math.max(maxFrameBytes, report.frameStats.maxBytes);
  maxEnemies = Math.max(maxEnemies, report.peakEnemies);
  maxProjectiles = Math.max(maxProjectiles, report.peakProjectiles);
  if (report.invariantViolations.length > 0) {
    invariantRuns += 1;
    violationCount += report.invariantViolations.length;
  }
  for (const room of report.nodePath) roomTypes[room.type] = (roomTypes[room.type] ?? 0) + 1;
  for (const player of report.players) {
    for (const award of player.awards) awards[award.id] = (awards[award.id] ?? 0) + 1;
  }
}

const summary = {
  runs: reports.length,
  playerCount: options.players,
  policy: options.policy,
  baseSeed,
  outcomes,
  victoryRate: outcomes.victory / reports.length,
  reasons,
  avgTicks: Math.round(totalTicks / reports.length),
  avgDurationMs: Math.round(totalDurationMs / reports.length),
  avgRoomsCleared: Number((totalRoomsCleared / reports.length).toFixed(2)),
  maxFrameBytes,
  peakEnemies: maxEnemies,
  peakProjectiles: maxProjectiles,
  awards,
  roomTypes,
  runsWithInvariantViolations: invariantRuns,
  invariantViolationCount: violationCount,
};

if (options.json) {
  console.log(JSON.stringify(summary, null, 2));
  if (options.verbose) {
    console.log(
      JSON.stringify(
        reports.map(({ seed, report }) => ({ seed, report })),
        null,
        2,
      ),
    );
  }
} else {
  console.log(
    `runs=${summary.runs} players=${summary.playerCount} policy=${summary.policy} ` +
      `victories=${outcomes.victory} defeats=${outcomes.defeat} timeouts=${outcomes.timeout} ` +
      `victoryRate=${(summary.victoryRate * 100).toFixed(1)}% avgTicks=${summary.avgTicks} ` +
      `avgRoomsCleared=${summary.avgRoomsCleared} maxFrameBytes=${summary.maxFrameBytes} ` +
      `invariantViolations=${summary.invariantViolationCount}`,
  );
  console.log("reasons", JSON.stringify(summary.reasons));
  console.log("awards", JSON.stringify(summary.awards));
  console.log("roomTypes", JSON.stringify(summary.roomTypes));
  if (invariantRuns > 0) {
    for (const { seed, report } of reports) {
      if (report.invariantViolations.length > 0) {
        console.log(`violations seed=${seed}: ${report.invariantViolations.join("; ")}`);
      }
    }
  }
}

if (invariantRuns > 0) process.exit(1);
