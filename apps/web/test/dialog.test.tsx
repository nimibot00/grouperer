// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog } from "../src/ui/Dialog.js";

afterEach(() => {
  cleanup();
});

function Harness(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const secondRef = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      {open ? (
        <Dialog title="Test dialog" onClose={() => setOpen(false)} initialFocusRef={secondRef}>
          <button type="button">First action</button>
          <button ref={secondRef} type="button" onClick={() => setOpen(false)}>
            Second action
          </button>
        </Dialog>
      ) : null}
    </div>
  );
}

describe("Dialog focus management", () => {
  it("focuses the preferred control, traps Tab/Shift+Tab and restores focus", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: /open dialog/i });
    trigger.focus();
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: /test dialog/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const first = screen.getByRole("button", { name: /first action/i });
    const second = screen.getByRole("button", { name: /second action/i });
    await waitFor(() => expect(second).toHaveFocus());

    await user.tab();
    expect(first).toHaveFocus();
    await user.tab();
    expect(second).toHaveFocus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.tab({ shift: true });
    expect(second).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
