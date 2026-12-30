import type { Settings } from "./settings.js";

/** Reflect settings on the document root so CSS and E2E checks can inspect them (C9 section 7). */
export function applySettingsToDocument(
  settings: Settings,
  root: Pick<HTMLElement, "dataset" | "classList"> | null = typeof document === "undefined"
    ? null
    : document.documentElement,
): void {
  if (root === null) return;
  root.dataset.reducedMotion = settings.reducedMotion ? "true" : "false";
  root.dataset.showDamageNumbers = settings.showDamageNumbers ? "true" : "false";
  root.dataset.showControlHints = settings.showControlHints ? "true" : "false";
  root.dataset.muted = settings.muted ? "true" : "false";
  if (settings.reducedMotion) root.classList.add("reduced-motion");
  else root.classList.remove("reduced-motion");
}
