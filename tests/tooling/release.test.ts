import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

const packagePaths = [
  "package.json",
  "packages/protocol/package.json",
  "packages/sim/package.json",
  "packages/game/package.json",
  "apps/server/package.json",
  "apps/web/package.json",
];

describe("release v0.1.0 metadata", () => {
  it("keeps every workspace package at version 0.1.0", () => {
    for (const path of packagePaths) {
      const pkg = JSON.parse(read(path)) as { version?: string };
      expect(pkg.version, path).toBe("0.1.0");
    }
  });

  it("ships a curated CHANGELOG with a 0.1.0 section and release checklist", () => {
    const changelog = read("CHANGELOG.md");
    expect(changelog).toContain("## [0.1.0] - 2026-12-30");
    expect(changelog).toContain("First playable release");
    expect(changelog).toContain("B-023");
    const checklist = read("docs/release-checklist.md");
    expect(checklist).toContain("G-4");
    expect(checklist).toContain("v0.1.0");
    expect(checklist).toContain("Sign-off");
  });

  it("defines a tag-driven release workflow that verifies, builds the image and publishes changelog notes", () => {
    const workflow = read(".github/workflows/release.yml");
    expect(workflow).toContain('tags:\n      - "v*"');
    expect(workflow).toContain("pnpm verify");
    expect(workflow).toContain("pnpm load:smoke");
    expect(workflow).toContain("pnpm test:e2e");
    expect(workflow).toContain("docker build");
    expect(workflow).toContain("scripts/capture-release-notes.mjs");
    expect(workflow).toContain("gh release create");
    expect(workflow).toContain("contents: write");
    // Actions must be pinned to commit SHAs, never floating tags.
    expect(workflow).not.toMatch(/uses:\s+\S+@(v\d+|main|master)\b/);
  });
});
