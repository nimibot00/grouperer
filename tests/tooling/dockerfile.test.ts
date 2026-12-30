import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dockerfile = readFileSync(new URL("../../Dockerfile", import.meta.url), "utf8");
const dockerignore = readFileSync(new URL("../../.dockerignore", import.meta.url), "utf8");
const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");

describe("production container definition", () => {
  it("uses Node 26 slim, multi-stage build, production deps, non-root user and healthcheck", () => {
    expect(dockerfile).toMatch(/FROM node:26\.15\.1-slim AS builder/);
    expect(dockerfile).toMatch(/FROM node:26\.15\.1-slim AS runtime/);
    expect(dockerfile).toContain("pnpm install --frozen-lockfile");
    expect(dockerfile).toContain("pnpm install --prod --frozen-lockfile");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain("HEALTHCHECK");
    expect(dockerfile).toContain("/healthz");
    expect(dockerfile).not.toMatch(/APP_ORIGINS\s*=/);
    expect(dockerfile).not.toMatch(/password|secret|token/i);
  });

  it("excludes local/generated and secret files from the build context", () => {
    for (const entry of ["node_modules", ".git", ".env", "coverage", "tests"]) {
      expect(dockerignore.split(/\r?\n/)).toContain(entry);
    }
  });

  it("builds, boots and health-checks the image in CI", () => {
    expect(ci).toContain("name: Container");
    expect(ci).toContain("docker build");
    expect(ci).toContain("/healthz");
    expect(ci).toContain("id -u");
  });
});
