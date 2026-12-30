// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noticePresentation } from "../src/app/notices.js";
import { applySettingsToDocument } from "../src/settings/applySettings.js";
import { createSettingsStore, DEFAULT_SETTINGS } from "../src/settings/settings.js";
import { AWAY_CUE_THRESHOLD_MS, AwayCue, shouldShowAwayCue } from "../src/ui/AwayCue.js";
import {
  ConnectionErrorScreen,
  ReconnectBanner,
  ReconnectSlowOverlay,
  SessionReplacedScreen,
} from "../src/ui/ConnectionOverlays.js";
import { ContextLossOverlay } from "../src/ui/ContextLossOverlay.js";
import { ControlHints } from "../src/ui/ControlHints.js";
import { SettingsSection } from "../src/ui/SettingsSection.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete document.documentElement.dataset.reducedMotion;
  document.documentElement.classList.remove("reduced-motion");
});

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  } as unknown as Storage;
}

describe("recovery overlays and notices", () => {
  it("maps kicked and abandoned notices to toast copy", () => {
    expect(
      noticePresentation({ code: "kicked", message: "You were removed from the room." }),
    ).toEqual({
      tone: "error",
      message: "You were removed from the room.",
      clearRoom: true,
    });
    expect(noticePresentation({ code: "abandoned", message: "Run abandoned." })).toEqual({
      tone: "info",
      message: "Run abandoned. Back to the lobby.",
      clearRoom: false,
    });
    expect(noticePresentation({ code: "custom", message: "Hello" })).toEqual({
      tone: "info",
      message: "Hello",
      clearRoom: false,
    });
  });

  it("shows a reconnect banner and a slow reconnect overlay after 2 seconds", () => {
    vi.useFakeTimers();
    const { rerender } = render(<ReconnectBanner status="reconnecting" />);
    expect(screen.getByTestId("reconnect-banner")).toHaveTextContent(/reconnecting/i);
    rerender(
      <>
        <ReconnectBanner status="reconnecting" />
        <ReconnectSlowOverlay status="reconnecting" delayMs={2000} />
      </>,
    );
    expect(screen.queryByTestId("reconnect-overlay")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.queryByTestId("reconnect-overlay")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("reconnect-overlay")).toHaveTextContent(/still reconnecting/i);
    rerender(
      <>
        <ReconnectBanner status="connected" />
        <ReconnectSlowOverlay status="connected" delayMs={2000} />
      </>,
    );
    expect(screen.queryByTestId("reconnect-banner")).not.toBeInTheDocument();
    expect(screen.queryByTestId("reconnect-overlay")).not.toBeInTheDocument();
  });

  it("renders session replaced and connection error screens", () => {
    const first = render(<SessionReplacedScreen />);
    expect(screen.getByTestId("session-replaced")).toHaveTextContent(
      /session was opened in another tab/i,
    );
    first.unmount();

    render(<ConnectionErrorScreen code="SESSION_EXPIRED" />);
    expect(screen.getByTestId("connection-error")).toHaveTextContent(/session has expired/i);
    expect(screen.getByRole("button", { name: /reload grouperer/i })).toBeInTheDocument();
  });

  it("retries from the WebGL context-loss overlay", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ContextLossOverlay onRetry={onRetry} />);
    expect(screen.getByTestId("context-loss-overlay")).toHaveTextContent(/graphics interrupted/i);
    await user.click(screen.getByRole("button", { name: /reload canvas/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the "Welcome back" cue after being hidden for more than 5 seconds', () => {
    expect(shouldShowAwayCue(AWAY_CUE_THRESHOLD_MS)).toBe(false);
    expect(shouldShowAwayCue(AWAY_CUE_THRESHOLD_MS + 1)).toBe(true);
    expect(shouldShowAwayCue(Number.NaN)).toBe(false);

    vi.useFakeTimers();
    vi.setSystemTime(0);
    let hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    render(<AwayCue />);
    hidden = true;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    hidden = false;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByTestId("away-cue")).toHaveTextContent(/welcome back/i);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId("away-cue")).not.toBeInTheDocument();
  });
});

describe("settings and accessibility polish", () => {
  it("persists settings toggles and reflects them on the document root", async () => {
    const user = userEvent.setup();
    const store = createSettingsStore(memoryStorage());
    render(<SettingsSection store={store} />);
    const mute = screen.getByRole("checkbox", { name: /mute audio/i });
    const reduced = screen.getByRole("checkbox", { name: /reduced motion/i });
    const damage = screen.getByRole("checkbox", { name: /show damage numbers/i });
    await user.click(mute);
    expect(store.getState().muted).toBe(true);
    await user.click(reduced);
    expect(store.getState().reducedMotion).toBe(true);
    expect(damage).toBeDisabled();
    expect(damage).not.toBeChecked();

    applySettingsToDocument(store.getState());
    expect(document.documentElement.dataset.reducedMotion).toBe("true");
    expect(document.documentElement.classList.contains("reduced-motion")).toBe(true);
    store.set({ reducedMotion: false });
    applySettingsToDocument(store.getState());
    expect(document.documentElement.dataset.reducedMotion).toBe("false");
    expect(document.documentElement.classList.contains("reduced-motion")).toBe(false);
  });

  it("hides control hints when toggled off or after 15 seconds", () => {
    vi.useFakeTimers();
    const store = createSettingsStore(memoryStorage());
    expect(store.getState()).toEqual(DEFAULT_SETTINGS);
    render(<ControlHints store={store} durationMs={100} />);
    expect(screen.getByTestId("control-hints")).toHaveTextContent(/wasd move/i);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.queryByTestId("control-hints")).not.toBeInTheDocument();

    cleanup();
    store.set({ showControlHints: false });
    render(<ControlHints store={store} durationMs={1000} />);
    expect(screen.queryByTestId("control-hints")).not.toBeInTheDocument();
  });
});
