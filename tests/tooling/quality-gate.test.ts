import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface RootPackage {
  readonly scripts?: Record<string, string>;
}

const rootPackage = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as RootPackage;

describe("quality gate", () => {
  it("runs Biome check (format, lint and assist) from pnpm lint", () => {
    // Regression for B-021: `biome lint`/`biome format` missed organizeImports
    // errors that the pre-commit hook (`biome check --staged`) rejected.
    expect(rootPackage.scripts?.lint).toBe("biome check .");
  });

  it("wires formatting, lint, typecheck, tests and build into pnpm verify", () => {
    const verify = rootPackage.scripts?.verify ?? "";
    for (const step of [
      "pnpm format:check",
      "pnpm lint",
      "pnpm typecheck",
      "pnpm test",
      "pnpm build",
    ]) {
      expect(verify).toContain(step);
    }
  });
});
