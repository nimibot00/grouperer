import { expect, test } from "@playwright/test";
import { castMapVote, createRoomViaUi, joinRoomViaUi, startRun } from "./helpers.js";

test.describe("recovery, host handoff and abandon", () => {
  test("host closing tab migrates host to the remaining player", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    try {
      const code = await createRoomViaUi(pageA, "Host");
      await joinRoomViaUi(pageB, code, "Guest");
      await expect(pageA.getByRole("button", { name: /start run/i })).toBeVisible();
      await expect(pageB.getByRole("button", { name: /start run/i })).toHaveCount(0);
      await pageA.close();
      await expect(pageB.getByRole("button", { name: /start run/i })).toBeVisible({
        timeout: 10_000,
      });
      await expect(pageB.getByText(/host/i).first()).toBeVisible();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("reload restores state during a map vote", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    try {
      const code = await createRoomViaUi(pageA, "Voter");
      await joinRoomViaUi(pageB, code, "Reloader");
      await startRun(pageA, [pageA, pageB]);
      const label = await pageA
        .locator('button[aria-label*="reachable"]')
        .first()
        .getAttribute("aria-label");
      if (label === null) throw new Error("missing reachable node label");
      await pageB.reload();
      await expect(pageB.getByTestId("screen-map")).toBeVisible();
      await expect(pageB.getByText(/vote open/i)).toBeVisible();
      await pageA.locator(`button[aria-label="${label}"]`).click();
      await pageB.locator(`button[aria-label="${label}"]`).click();
      await Promise.all([
        pageA.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
        pageB.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
      ]);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test("reconnect mid-room restores HUD and host can abandon to lobby", async ({ browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();
    try {
      const code = await createRoomViaUi(pageA, "Lead");
      await joinRoomViaUi(pageB, code, "Second");
      await startRun(pageA, [pageA, pageB]);
      await castMapVote([pageA, pageB]);
      await Promise.all([
        pageA.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
        pageB.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
      ]);
      // Reload the guest mid-room: session cookie reattaches and restores the HUD.
      await pageB.reload();
      await expect(pageB.getByTestId("room-surface")).toBeVisible();
      await expect(pageB.getByTestId("team-panel")).toContainText(/second/i);
      await expect(pageB.getByTestId("team-panel")).toContainText(/lead/i);
      await expect(pageB.getByTestId("objective-panel")).toBeVisible();

      // Host opens help -> Abandon run -> confirm; both return to the lobby.
      await pageA.getByRole("button", { name: /open help/i }).click();
      await pageA.getByRole("button", { name: /abandon run/i }).click();
      await expect(pageA.getByRole("alertdialog")).toContainText(/no results or awards/i);
      await pageA
        .getByRole("button", { name: /abandon run/i })
        .last()
        .click();
      await Promise.all([
        pageA.getByTestId("screen-lobby").waitFor({ state: "visible", timeout: 15_000 }),
        pageB.getByTestId("screen-lobby").waitFor({ state: "visible", timeout: 15_000 }),
      ]);
      await expect(pageB.getByText(/run abandoned/i)).toBeVisible();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
