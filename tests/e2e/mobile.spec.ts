import { expect, test } from "@playwright/test";
import { castMapVote, createRoomViaUi, joinRoomViaUi, startRun } from "./helpers.js";

test.describe("mobile and touch", () => {
  test("portrait menus fit 320 px without horizontal scroll", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 320, height: 568 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    try {
      await page.goto("/");
      const landingOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(landingOverflow).toBe(false);
      await page.getByLabel(/your name/i).fill("Tiny");
      await page.getByRole("button", { name: /create room/i }).click();
      await expect(page.getByTestId("screen-lobby")).toBeVisible();
      const lobbyOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(lobbyOverflow).toBe(false);
    } finally {
      await context.close();
    }
  });

  test("portrait room shows rotate overlay; landscape shows canvas and touch controls", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const desktopCtx = await browser.newContext();
    const mobile = await mobileCtx.newPage();
    const desktop = await desktopCtx.newPage();
    try {
      const code = await createRoomViaUi(desktop, "Desk");
      await joinRoomViaUi(mobile, code, "Phone");
      await startRun(desktop, [desktop, mobile]);
      await castMapVote([desktop, mobile]);
      await Promise.all([
        desktop.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
        mobile.getByTestId("rotate-overlay").waitFor({ state: "visible", timeout: 15_000 }),
      ]);
      await expect(mobile.getByTestId("room-surface")).toHaveCount(0);
      await expect(mobile.getByRole("heading", { name: /rotate your phone/i })).toBeVisible();

      await mobile.setViewportSize({ width: 844, height: 390 });
      await expect(mobile.getByTestId("room-surface")).toBeVisible({ timeout: 15_000 });
      await expect(mobile.getByTestId("rotate-overlay")).toHaveCount(0);
      await expect(mobile.getByTestId("touch-controls")).toBeVisible();
      await expect(mobile.getByTestId("touch-dash")).toBeVisible();
      await expect(mobile.getByTestId("touch-interact")).toBeVisible();

      // Dispatch touch stick and button pointer events (multi-touch separate pointer ids).
      const moveZone = mobile.getByTestId("touch-move-zone");
      const aimZone = mobile.getByTestId("touch-aim-zone");
      await moveZone.dispatchEvent("pointerdown", {
        pointerId: 11,
        pointerType: "touch",
        clientX: 100,
        clientY: 260,
        isPrimary: true,
      });
      await aimZone.dispatchEvent("pointerdown", {
        pointerId: 12,
        pointerType: "touch",
        clientX: 650,
        clientY: 220,
        isPrimary: false,
      });
      await moveZone.dispatchEvent("pointermove", {
        pointerId: 11,
        pointerType: "touch",
        clientX: 150,
        clientY: 260,
      });
      await aimZone.dispatchEvent("pointermove", {
        pointerId: 12,
        pointerType: "touch",
        clientX: 700,
        clientY: 220,
      });
      await mobile.getByTestId("touch-dash").dispatchEvent("pointerdown", {
        pointerId: 13,
        pointerType: "touch",
      });
      await mobile.getByTestId("touch-interact").dispatchEvent("pointerdown", {
        pointerId: 14,
        pointerType: "touch",
      });
      await moveZone.dispatchEvent("pointerup", { pointerId: 11, pointerType: "touch" });
      await aimZone.dispatchEvent("pointerup", { pointerId: 12, pointerType: "touch" });
      await mobile.getByTestId("touch-dash").dispatchEvent("pointerup", { pointerId: 13 });
      await mobile.getByTestId("touch-interact").dispatchEvent("pointerup", { pointerId: 14 });
      // Page remains healthy and HUD visible after input dispatch.
      await expect(mobile.getByTestId("objective-panel")).toBeVisible();
    } finally {
      await mobileCtx.close();
      await desktopCtx.close();
    }
  });
});
