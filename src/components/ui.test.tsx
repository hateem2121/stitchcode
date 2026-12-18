import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pill, Seg, Tip } from "./ui";

describe("Accessible UI primitives", () => {
  it("Tip renders a native focusable button and toggles via click, Enter, Space, Escape, close button, and outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Tip
          label="Your link"
          text="Paste any web address people should open."
        />
        <button type="button">Outside target</button>
      </div>,
    );

    const trigger = screen.getByRole("button", {
      name: "More information about Your link",
    });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open by click
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByText("Paste any web address people should open."),
    ).toBeInTheDocument();

    // Close by Escape
    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText("Paste any web address people should open."),
    ).not.toBeInTheDocument();

    // Open by keyboard Enter
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Close by keyboard Space
    await user.keyboard(" ");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open again and close via close button
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Close help" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open again and close via outside click
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Outside target" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("Pill forwards aria-label", () => {
    render(<Pill aria-label="Copy QR code to clipboard">Icon</Pill>);
    expect(
      screen.getByRole("button", { name: "Copy QR code to clipboard" }),
    ).toBeInTheDocument();
  });

  it("Seg forwards aria-labelledby to its radiogroup", () => {
    const onChange = vi.fn();
    render(
      <div>
        <span id="dot-label">Dot shape</span>
        <Seg
          aria-labelledby="dot-label"
          value="square"
          onChange={onChange}
          options={[
            { value: "square", label: "Square" },
            { value: "dots", label: "Dots" },
          ]}
        />
      </div>,
    );
    expect(
      screen.getByRole("radiogroup", { name: "Dot shape" }),
    ).toBeInTheDocument();
  });
});
