#!/usr/bin/env node
// Enforces web bundle gzip budgets (PLAN section 6.4 / B-015): initial JS <=250 KB, game route <=700 KB.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "apps", "web", "dist");
const KB = 1024;
const INITIAL_LIMIT = 250 * KB;
const GAME_ROUTE_LIMIT = 700 * KB;

if (!existsSync(join(dist, "index.html"))) {
  console.error("apps/web/dist/index.html missing — run `pnpm build` before check:budgets");
  process.exit(1);
}
const assetsDir = join(dist, "assets");
const assets = readdirSync(assetsDir);
const html = readFileSync(join(dist, "index.html"), "utf8");
const initialScripts = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((match) =>
  match[1].replace(/^\//, ""),
);
if (initialScripts.length === 0) {
  console.error("Could not find the initial script in apps/web/dist/index.html");
  process.exit(1);
}
const gzipSize = (relativePath) =>
  gzipSync(readFileSync(join(dist, relativePath)), { level: 9 }).length;
const initialBytes = initialScripts.reduce((sum, file) => sum + gzipSize(file), 0);
const gameChunks = assets.filter((name) => /^GameSurface-.*\.js$/.test(name));
if (gameChunks.length === 0) {
  console.error("Missing lazy GameSurface chunk in apps/web/dist/assets");
  process.exit(1);
}
const gameBytes = gameChunks.reduce((sum, name) => sum + gzipSize(`assets/${name}`), 0);
const e2eLeftovers = assets.filter((name) => /e2eHook|axe/.test(name));

const failed = [];
if (initialBytes > INITIAL_LIMIT) {
  failed.push(`initial JS ${(initialBytes / KB).toFixed(1)} KB gzip > 250 KB`);
}
if (gameBytes > GAME_ROUTE_LIMIT) {
  failed.push(`game route ${(gameBytes / KB).toFixed(1)} KB gzip > 700 KB`);
}
if (e2eLeftovers.length > 0) {
  failed.push(`E2E-only assets leaked into production dist: ${e2eLeftovers.join(", ")}`);
}
if (failed.length > 0) {
  console.error("Bundle budget check failed:");
  for (const reason of failed) console.error(` - ${reason}`);
  process.exit(1);
}
console.log(
  `Bundle budgets OK: initial ${(initialBytes / KB).toFixed(1)} KB gzip (limit 250 KB), ` +
    `game route ${(gameBytes / KB).toFixed(1)} KB gzip (limit 700 KB).`,
);
