import { expect, type Page } from "@playwright/test";

export const FAST_SEED = "E2E2E2";
export const MENU_SELECTOR =
  '[data-testid="screen-map"], [data-testid="screen-reward"], [data-testid="screen-results"]';

type E2eWindow = typeof window & {
  __groupererE2E?: { setAutoPlay(enabled: boolean): void; getDebug?(): unknown };
  axe?: {
    run(
      context: Document,
      options?: unknown,
    ): Promise<{
      violations: Array<{ id: string; impact: string; help: string; nodes: unknown[] }>;
    }>;
  };
};

export async function createRoomViaUi(page: Page, name: string): Promise<string> {
  await page.goto("/");
  await page.getByLabel(/your name/i).fill(name);
  await page.getByRole("button", { name: /create room/i }).click();
  await expect(page.getByTestId("screen-lobby")).toBeVisible();
  const heading = await page.getByRole("heading", { name: /room [a-z0-9]{6}/i }).innerText();
  const match = /room\s+([A-Z0-9]{6})/i.exec(heading);
  if (match?.[1] === undefined) throw new Error(`could not read room code from "${heading}"`);
  return match[1];
}

export async function joinRoomViaUi(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`/r/${code}`);
  await page.getByLabel(/your name/i).fill(name);
  await page.getByRole("button", { name: /join room/i }).click();
  await expect(page.getByTestId("screen-lobby")).toBeVisible();
}

export async function startRun(host: Page, pages: readonly Page[]): Promise<void> {
  await host.getByRole("button", { name: /start run/i }).click();
  await Promise.all(pages.map((page) => page.getByTestId("screen-map").waitFor()));
}

export async function menuScreen(page: Page): Promise<"map" | "reward" | "results"> {
  const handle = await page.waitForFunction(() => {
    if (document.querySelector('[data-testid="screen-results"]')) return "results";
    if (document.querySelector('[data-testid="screen-reward"]')) return "reward";
    if (document.querySelector('[data-testid="screen-map"]')) return "map";
    return false;
  });
  return (await handle.jsonValue()) as "map" | "reward" | "results";
}

export async function waitForMenu(pages: readonly Page[], timeout = 45_000): Promise<void> {
  try {
    await Promise.all(
      pages.map((page) =>
        page.locator(MENU_SELECTOR).first().waitFor({ state: "visible", timeout }),
      ),
    );
  } catch (error) {
    const body = await pages[0]
      ?.locator("body")
      .innerText()
      .catch(() => "");
    const debug = await Promise.all(
      pages.map((page) =>
        page
          .evaluate(() => (window as E2eWindow).__groupererE2E?.getDebug?.() ?? "no-hook")
          .catch((inner: unknown) => String(inner)),
      ),
    );
    throw new Error(
      `waitForMenu timed out. page text: ${(body ?? "").slice(0, 800)} debug=${JSON.stringify(debug)}`,
      { cause: error },
    );
  }
}

export async function enableAutoPlay(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as E2eWindow).__groupererE2E), null, {
    timeout: 15_000,
  });
  await page.evaluate(() => {
    (window as E2eWindow).__groupererE2E?.setAutoPlay(true);
  });
}

export async function castMapVote(
  pages: readonly Page[],
  options: { preferAttack?: boolean } = {},
): Promise<void> {
  const [first, ...rest] = pages;
  if (first === undefined) return;
  const reachable = first.locator('button[aria-label*="reachable"]');
  await expect(reachable.first()).toBeVisible();
  const labels = await reachable.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute("aria-label") ?? ""),
  );
  let chosen = labels[0] ?? "";
  if (options.preferAttack === true) {
    chosen = labels.find((label) => label.includes("Attack room")) ?? chosen;
  }
  for (const page of pages) {
    await page.locator(`button[aria-label="${chosen}"]`).click();
  }
  const enterNow = first.getByRole("button", { name: /enter now/i });
  if ((await enterNow.count()) > 0 && (await enterNow.isVisible())) {
    await enterNow.click();
  }
  await Promise.all(
    pages.map((page) => page.getByTestId("screen-map").waitFor({ state: "detached" })),
  );
  void rest;
}

export async function castRewardVote(pages: readonly Page[]): Promise<void> {
  for (const page of pages) {
    await page.locator('[data-testid="screen-reward"] ul li button').first().click();
  }
  await Promise.all(
    pages.map((page) => page.getByTestId("screen-reward").waitFor({ state: "detached" })),
  );
}

export async function playRoomWithAutopilot(pages: readonly Page[]): Promise<void> {
  await Promise.all(
    pages.map((page) =>
      page.getByTestId("room-surface").waitFor({ state: "visible", timeout: 15_000 }),
    ),
  );
  await Promise.all(pages.map(enableAutoPlay));
  await waitForMenu(pages, 45_000);
}

export async function completeRunWithUi(pages: readonly Page[]): Promise<"victory" | "defeat"> {
  await waitForMenu(pages);
  for (let guard = 0; guard < 40; guard += 1) {
    const states = await Promise.all(pages.map(menuScreen));
    if (states.every((state) => state === "results")) {
      const heading = await pages[0]?.getByTestId("screen-results").innerText();
      return /defeat/i.test(heading ?? "") ? "defeat" : "victory";
    }
    if (states.every((state) => state === "map")) {
      await castMapVote(pages);
      await playRoomWithAutopilot(pages);
      continue;
    }
    if (states.every((state) => state === "reward")) {
      await castRewardVote(pages);
      await waitForMenu(pages);
      continue;
    }
    // Pages briefly disagree while a broadcast is in flight; wait for both menus.
    await waitForMenu(pages);
  }
  throw new Error("run did not complete within UI guard");
}

export async function expectNoSeriousAxeViolations(page: Page): Promise<void> {
  const hasAxe = await page.evaluate(() => Boolean((window as E2eWindow).axe));
  if (!hasAxe) await page.addScriptTag({ url: "/axe.min.js" });
  const result = await page.evaluate(async () => {
    const axe = (window as E2eWindow).axe;
    if (axe === undefined) throw new Error("axe not loaded");
    return axe.run(document);
  });
  const serious = result.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    serious.map((violation) => ({
      id: violation.id,
      help: violation.help,
      nodes: violation.nodes.slice(0, 3),
    })),
  ).toEqual([]);
}
