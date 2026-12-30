import { expect, test } from "@playwright/test";
import {
  castMapVote,
  completeRunWithUi,
  createRoomViaUi,
  expectNoSeriousAxeViolations,
  FAST_SEED,
  joinRoomViaUi,
  playRoomWithAutopilot,
  startRun,
} from "./helpers.js";

test.describe("E2E fast-balance full run", () => {
  test("two browser contexts complete a full run, see results and rematch", async ({ browser }) => {
    test.setTimeout(120_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    const pages = [pageA, pageB];
    try {
      const code = await createRoomViaUi(pageA, "Ada");
      await joinRoomViaUi(pageB, code, "Bea");
      await expectNoSeriousAxeViolations(pageA);
      await pageA.getByRole("button", { name: /open help/i }).click();
      await expectNoSeriousAxeViolations(pageA);
      await pageA.getByRole("button", { name: /^close$/i }).click();

      await startRun(pageA, pages);
      await expect(pageA.getByTestId("screen-map")).toContainText(`GRP-${FAST_SEED}`);
      await expectNoSeriousAxeViolations(pageA);

      let sawReward = false;
      await castMapVote(pages);
      await playRoomWithAutopilot(pages);
      for (let guard = 0; guard < 30; guard += 1) {
        const rewardVisible = await pageA.getByTestId("screen-reward").count();
        const resultsVisible = await pageA.getByTestId("screen-results").count();
        if (resultsVisible > 0) break;
        if (rewardVisible > 0) {
          sawReward = true;
          await expectNoSeriousAxeViolations(pageA);
          await pageA.locator('[data-testid="screen-reward"] ul li button').first().click();
          await pageB.locator('[data-testid="screen-reward"] ul li button').first().click();
          await Promise.all(
            pages.map((page) => page.getByTestId("screen-reward").waitFor({ state: "detached" })),
          );
          await pageA.getByTestId("screen-map").waitFor();
          await castMapVote(pages);
          await playRoomWithAutopilot(pages);
          continue;
        }
        await pageA.getByTestId("screen-map").waitFor();
        await castMapVote(pages);
        await playRoomWithAutopilot(pages);
      }
      expect(sawReward).toBe(true);
      await expect(pageA.getByTestId("screen-results")).toContainText(/dawn breaks/i);
      await expect(pageB.getByTestId("screen-results")).toContainText(/dawn breaks/i);
      await expect(pageA.getByTestId("screen-results")).toContainText(`GRP-${FAST_SEED}`);
      await expect(pageA.getByTestId("screen-results")).toContainText(/6/);
      await expectNoSeriousAxeViolations(pageA);

      await pageA.getByRole("button", { name: /play again/i }).click();
      await pageA.getByTestId("screen-map").waitFor();
      await pageB.getByTestId("screen-map").waitFor();
      const rematchText = await pageA.getByTestId("screen-map").innerText();
      expect(rematchText).not.toContain(`GRP-${FAST_SEED}`);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("idle players wipe in attack room -> defeat results -> back to lobby", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    const pages = [pageA, pageB];
    try {
      const code = await createRoomViaUi(pageA, "Cid");
      await joinRoomViaUi(pageB, code, "Dee");
      await startRun(pageA, pages);
      await castMapVote(pages, { preferAttack: true });
      await Promise.all(
        pages.map((page) =>
          page.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
        ),
      );
      // Do not enable autopilot; the whole party stays idle and gets wiped.
      await Promise.all(
        pages.map((page) =>
          page.getByTestId("screen-results").waitFor({ state: "visible", timeout: 60_000 }),
        ),
      );
      await expect(pageA.getByTestId("screen-results")).toContainText(/defeat/i);
      await expect(pageB.getByTestId("screen-results")).toContainText(/defeat/i);
      await pageA.getByRole("button", { name: /back to lobby/i }).click();
      await Promise.all(
        pages.map((page) => page.getByTestId("screen-lobby").waitFor({ state: "visible" })),
      );
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("landing does not load the lazy game chunk before entering a room", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      const scripts = await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((name) => name.endsWith(".js")),
      );
      expect(scripts.some((name) => /GameSurface|e2eHook|three/i.test(name))).toBe(false);
      const horizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(horizontalOverflow).toBe(false);
    } finally {
      await context.close();
    }
  });

  test("keyboard-only map voting works", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    try {
      const code = await createRoomViaUi(pageA, "Eve");
      await joinRoomViaUi(pageB, code, "Fox");
      await startRun(pageA, [pageA, pageB]);
      const reachable = pageA.locator('button[aria-label*="reachable"]').first();
      await reachable.focus();
      await pageA.keyboard.press("Enter");
      await expect(reachable).toHaveAttribute("aria-pressed", "true");
      await pageB.locator('button[aria-label*="reachable"]').first().click();
      await pageA.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("completeRunWithUi helper remains exported", () => {
    expect(typeof completeRunWithUi).toBe("function");
  });
});
