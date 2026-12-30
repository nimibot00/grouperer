// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../src/ui/ErrorBoundary.js";
import { ToastViewport } from "../src/ui/Toast.js";
import { toastStore } from "../src/ui/toastStore.js";

afterEach(() => {
  cleanup();
  toastStore.clear();
});

function Boom(): React.JSX.Element {
  throw new Error("boom");
}

describe("ErrorBoundary and toast system", () => {
  it("renders a recovery screen when a child throws", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("heading", { name: /lantern flickered out/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reload grouperer/i })).toBeInTheDocument();
    spy.mockRestore();
  });

  it("shows queued toasts with accessible roles", () => {
    toastStore.add("Saved locally", "success");
    render(<ToastViewport />);
    expect(screen.getByRole("status")).toHaveTextContent("Saved locally");
  });
});
