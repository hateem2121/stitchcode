import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Tip } from "./ui";

describe("Tip component", () => {
  it("renders a semantic button trigger that toggles help text on tap/click and closes on outside tap or Escape", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <span data-testid="outside">Outside area</span>
        <Tip text="Cameras need at least 4 squares of clear space." />
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More info" });
    expect(trigger).toHaveAttribute("type", "button");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Tap/click opens the help popover
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("tooltip")).toHaveTextContent(
      "Cameras need at least 4 squares of clear space.",
    );

    // Pressing Escape dismisses it
    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Open again, then tap outside to dismiss
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerDown(screen.getByTestId("outside"));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
