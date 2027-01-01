import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  define: {
    __E2E_BUILD__: "false",
  },
  resolve: {
    alias: {
      "@grouperer/protocol": fromRoot("./packages/protocol/src/index.ts"),
      "@grouperer/sim": fromRoot("./packages/sim/src/index.ts"),
      "@grouperer/game": fromRoot("./packages/game/src/index.ts"),
    },
  },
  test: {
    environment: "node",
    include: [
      "packages/*/test/**/*.test.ts",
      "apps/*/test/**/*.test.ts",
      "apps/*/test/**/*.test.tsx",
      "tests/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      reportsDirectory: "coverage",
      include: ["packages/*/src/**/*.ts", "apps/*/src/**/*.ts", "apps/*/src/**/*.tsx"],
      exclude: ["**/*.test.ts", "**/dist/**", "**/node_modules/**"],
      // PLAN §1/#10 and §6 coverage gates, enforced by `pnpm test:coverage` (in verify/CI).
      thresholds: {
        "packages/protocol/src/**": { statements: 95 },
        "packages/sim/src/**": { branches: 90, lines: 90 },
        "packages/game/src/**": { branches: 90, lines: 90 },
        "apps/server/src/**": { lines: 80 },
      },
    },
  },
});
