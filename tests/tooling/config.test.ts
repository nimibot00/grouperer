import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

describe("project configuration hardening", () => {
  it("ships an env example plus .env loading for pnpm start", () => {
    const example = read(".env.example");
    for (const key of [
      "NODE_ENV",
      "PORT",
      "APP_ORIGINS",
      "TRUST_PROXY",
      "MAX_ACTIVE_ROOMS",
      "LOG_LEVEL",
      "E2E_FAST_BALANCE",
    ]) {
      expect(example).toContain(key);
    }
    expect(read("package.json")).toContain("--env-file-if-exists=.env");
  });

  it("locks the transitive glob override and strict pnpm/TypeScript settings", () => {
    const pkg = JSON.parse(read("package.json")) as {
      pnpm?: { overrides?: Record<string, string> };
    };
    expect(pkg.pnpm?.overrides?.glob).toBe("15.0.14");
    const npmrc = read(".npmrc");
    expect(npmrc).toContain("strict-peer-dependencies=true");
    expect(npmrc).toContain("engine-strict=true");
    expect(npmrc).toContain("save-exact=true");
    const tsconfig = JSON.parse(read("tsconfig.base.json")) as {
      compilerOptions?: Record<string, unknown>;
    };
    expect(tsconfig.compilerOptions?.strict).toBe(true);
    expect(tsconfig.compilerOptions?.exactOptionalPropertyTypes).toBe(true);
    expect(tsconfig.compilerOptions?.noUncheckedIndexedAccess).toBe(true);
    expect(tsconfig.compilerOptions?.noImplicitReturns).toBe(true);
    expect(tsconfig.compilerOptions?.allowUnreachableCode).toBe(false);
  });

  it("keeps zoom enabled and ships a self-hosted favicon", () => {
    const html = read("apps/web/index.html");
    expect(html).not.toContain("user-scalable=no");
    expect(html).toContain('rel="icon"');
    expect(html).toContain("/favicon.svg");
    expect(existsSync(new URL("../../apps/web/public/favicon.svg", import.meta.url))).toBe(true);
  });

  it("forbids focused Playwright tests in CI and tracks Docker base updates", () => {
    expect(read("playwright.config.ts")).toContain("forbidOnly: Boolean(process.env.CI)");
    expect(read(".github/dependabot.yml")).toContain('package-ecosystem: "docker"');
  });

  it("enforces the PLAN coverage gates in Vitest and pnpm verify", () => {
    const vitest = read("vitest.config.ts");
    expect(vitest).toContain("thresholds:");
    expect(vitest).toContain('"packages/protocol/src/**": { statements: 95 }');
    expect(vitest).toContain('"packages/sim/src/**": { branches: 90, lines: 90 }');
    expect(vitest).toContain('"packages/game/src/**": { branches: 90, lines: 90 }');
    expect(vitest).toContain('"apps/server/src/**": { lines: 80 }');
    expect(read("package.json")).toContain("pnpm test:coverage");
  });
});
