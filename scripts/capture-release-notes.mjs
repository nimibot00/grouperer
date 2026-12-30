#!/usr/bin/env node
// Extracts the CHANGELOG.md section for a version tag (e.g. "v0.1.0" -> "## [0.1.0]") to
// stdout. Used by the release workflow to publish curated GitHub Release notes.
import { readFileSync } from "node:fs";

const tag = process.argv[2] ?? "";
const version = tag.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`Usage: node scripts/capture-release-notes.mjs vX.Y.Z`);
  process.exit(2);
}
const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").replace(
  /\r\n/g,
  "\n",
);
const lines = changelog.split("\n");
const heading = `## [${version}]`;
const start = lines.findIndex((line) => line.startsWith(heading));
if (start < 0) {
  console.error(`No CHANGELOG section found for ${version}`);
  process.exit(1);
}
let end = lines.length;
for (let i = start + 1; i < lines.length; i += 1) {
  if (lines[i].startsWith("## [")) {
    end = i;
    break;
  }
}
const section = lines
  .slice(start, end)
  .join("\n")
  .replace(/\n+$/, "")
  .replace(`${heading}`, `## Grouperer ${tag}`)
  .trim();
process.stdout.write(`${section}\n`);
