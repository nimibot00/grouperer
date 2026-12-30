#!/usr/bin/env node
// Enforces dependency direction: apps/web may import only protocol + sim (never game/server).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webDir = join(root, "apps", "web");
const forbidden = [
  /^@grouperer\/game(?:\/|$)/,
  /^@grouperer\/server(?:\/|$)/,
  /(?:^|\/)apps\/server(?:\/|$)/,
  /(?:^|\/)packages\/game(?:\/|$)/,
  /(?:^|\/)server\/src(?:\/|$)/,
];
const violations = [];

const pkg = JSON.parse(readFileSync(join(webDir, "package.json"), "utf8"));
for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
  const deps = pkg[section] ?? {};
  for (const name of Object.keys(deps)) {
    if (forbidden.some((pattern) => pattern.test(name))) {
      violations.push(`apps/web/package.json ${section}: forbidden dependency ${name}`);
    }
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry)) continue;
    const text = readFileSync(full, "utf8");
    const specifiers = [
      ...text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)[`"']([^`"']+)[`"']/g),
    ].map((match) => match[1]);
    for (const specifier of specifiers) {
      if (forbidden.some((pattern) => pattern.test(specifier))) {
        violations.push(
          `${relative(root, full)}: forbidden import "${specifier}" (web depends only on protocol + sim)`,
        );
      }
    }
  }
}
walk(join(webDir, "src"));

if (violations.length > 0) {
  console.error("Dependency boundary check failed:");
  for (const violation of violations) console.error(` - ${violation}`);
  process.exit(1);
}
console.log(
  "Dependency boundaries OK (apps/web imports only @grouperer/protocol + @grouperer/sim).",
);
