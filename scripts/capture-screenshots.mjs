#!/usr/bin/env node
// Captures README screenshots from the built production SPA (run `pnpm build` first).
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createApp, loadConfig } from "../apps/server/dist/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "docs", "screenshots");
mkdirSync(outDir, { recursive: true });

const port = Number.parseInt(process.env.SCREENSHOT_PORT ?? "4188", 10);
const origin = `http://127.0.0.1:${port}`;
const config = loadConfig({
  NODE_ENV: "development",
  PORT: String(port),
  APP_ORIGINS: origin,
  LOG_LEVEL: "silent",
});
const handle = createApp({ config, logger: false });
await handle.app.listen({ port, host: "127.0.0.1" });
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByRole("heading", { name: "Grouperer" }).waitFor();
  await page.screenshot({ path: join(outDir, "landing.png") });

  await page.getByLabel(/your name/i).fill("Ada");
  await page.getByRole("button", { name: /create room/i }).click();
  await page.getByTestId("screen-lobby").waitFor();
  await page.screenshot({ path: join(outDir, "lobby.png") });

  await page.getByRole("button", { name: /start run/i }).click();
  await page.getByTestId("screen-map").waitFor();
  await page.screenshot({ path: join(outDir, "map.png") });
  await context.close();
  console.log("captured docs/screenshots/{landing,lobby,map}.png");
} finally {
  await browser.close();
  await handle.close();
}
