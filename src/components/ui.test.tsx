import { useState } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider, ConfirmDialog, useToast } from "./ui";

afterEach(() => {
  vi.useRealTimers();
});

function ToastHarness({ onUndo }: { onUndo?: () => void }) {
  const toast = useToast();
  return (
    <div>
      <input aria-label="Active input" />
      <button type="button" onClick={() => toast("info", "Plain message")}>
        Plain toast
      </button>
      <button
        type="button"
        onClick={() =>
          toast("info", "Build removed from history", {
            action: { label: "Undo", onClick: () => onUndo?.() },
          })
        }
      >
        Undo toast
      </button>
    </div>
  );
}

function ConfirmHarness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open dialog
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Clear all 3 saved builds?"
        description="This removes every saved QR code from this device and cannot be undone."
        confirmLabel="Clear all"
        onConfirm={onConfirm}
      />
    </div>
  );
}

describe("ToastProvider", () => {
  it("supports backwards-compatible plain toasts with 3200ms auto-dismiss", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByText("Plain toast"));
    expect(screen.getByText("Plain message")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3199);
    });
    expect(screen.getByText("Plain message")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    vi.useRealTimers();
    await waitFor(() => {
      expect(screen.queryByText("Plain message")).not.toBeInTheDocument();
    });
  });

  it("renders Undo action button with 6000ms default timeout, does not steal focus, and dismisses on click", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <ToastHarness onUndo={onUndo} />
      </ToastProvider>,
    );

    const input = screen.getByLabelText("Active input");
    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.click(screen.getByText("Undo toast"));
    expect(screen.getByText("Build removed from history")).toBeInTheDocument();
    const undoBtn = screen.getByRole("button", { name: "Undo" });
    expect(undoBtn).toBeInTheDocument();
    // Toast should not steal focus to the undo button
    expect(document.activeElement).not.toBe(undoBtn);

    // Still present after 5999ms
    act(() => {
      vi.advanceTimersByTime(5999);
    });
    expect(screen.getByText("Build removed from history")).toBeInTheDocument();

    // Clicking Undo invokes callback and immediately dismisses
    fireEvent.click(undoBtn);
    expect(onUndo).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    await waitFor(() => {
      expect(screen.queryByText("Build removed from history")).not.toBeInTheDocument();
    });
  });
});

describe("ConfirmDialog", () => {
  it("focuses Cancel initially, cancels on Escape or Cancel, and confirms on action click", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ConfirmHarness onConfirm={onConfirm} />);

    const trigger = screen.getByRole("button", { name: "Open dialog" });
    await user.click(trigger);

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("Clear all 3 saved builds?")).toBeInTheDocument();

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(cancelBtn).toHaveFocus();

    // Escape cancels cleanly without confirming
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    // Reopen and cancel with Cancel button
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    // Reopen and confirm
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
