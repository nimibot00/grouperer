import axe from "axe-core";
import { expect } from "vitest";

export async function expectAxeClean(container: HTMLElement = document.body): Promise<void> {
  const results = await axe.run(container, {
    rules: {
      // jsdom has no layout engine, so color contrast is verified by visual review.
      "color-contrast": { enabled: false },
    },
  });
  const serious = results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
  if (serious.length > 0) {
    const detail = serious
      .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`)
      .join("\n");
    throw new Error(`Serious axe violations:\n${detail}`);
  }
  expect(serious).toEqual([]);
}
