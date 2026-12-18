import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ColorField, Pill, Seg, Tip } from "./ui";
import { THEMES } from "../lib/themes";

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linearize = (channel: number) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexToRgb(hexA));
  const l2 = relativeLuminance(hexToRgb(hexB));
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("Seg component", () => {
  const options = [
    { value: "rounded" as const, label: "Rounded" },
    { value: "dots" as const, label: "Dots" },
    { value: "square" as const, label: "Square" },
  ];

  it("uses text-bg on the active radio button and text-ink-dim on inactive buttons", () => {
    const onChange = vi.fn();
    render(<Seg aria-label="Dot shape" options={options} value="rounded" onChange={onChange} />);

    const activeBtn = screen.getByRole("radio", { name: "Rounded" });
    const inactiveDots = screen.getByRole("radio", { name: "Dots" });
    const inactiveSquare = screen.getByRole("radio", { name: "Square" });

    expect(activeBtn).toHaveAttribute("aria-checked", "true");
    expect(activeBtn).toHaveClass("text-bg");
    expect(activeBtn).not.toHaveClass("text-accent-ink");
    expect(activeBtn).not.toHaveClass("hover:text-ink");
    expect(activeBtn.querySelector(".bg-ink")).toBeInTheDocument();

    for (const btn of [inactiveDots, inactiveSquare]) {
      expect(btn).toHaveAttribute("aria-checked", "false");
      expect(btn).toHaveClass("text-ink-dim", "hover:text-ink");
      expect(btn).not.toHaveClass("text-bg");
      expect(btn).not.toHaveClass("text-accent-ink");
      expect(btn.querySelector(".bg-ink")).not.toBeInTheDocument();
    }
  });

  it("calls onChange when an inactive option is clicked", () => {
    const onChange = vi.fn();
    render(<Seg aria-label="Dot shape" options={options} value="rounded" onChange={onChange} />);

    fireEvent.click(screen.getByRole("radio", { name: "Dots" }));
    expect(onChange).toHaveBeenCalledWith("dots");
  });

  it("meets WCAG 2.1 AA contrast (>= 4.5:1) for --t-bg on --t-ink across all themes", () => {
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

    expect(THEMES.length).toBeGreaterThan(0);

    for (const theme of THEMES) {
      const blockMatch = css.match(new RegExp(`\\[data-theme="${theme.id}"\\]\\s*\\{([^}]*)\\}`));
      expect(blockMatch, `Missing CSS block for theme "${theme.id}"`).not.toBeNull();

      const block = blockMatch![1];
      const bgMatch = block.match(/--t-bg:\s*(#[0-9a-fA-F]{3,6})/);
      const inkMatch = block.match(/--t-ink:\s*(#[0-9a-fA-F]{3,6})/);

      expect(bgMatch, `Missing --t-bg for theme "${theme.id}"`).not.toBeNull();
      expect(inkMatch, `Missing --t-ink for theme "${theme.id}"`).not.toBeNull();

      const ratio = contrastRatio(bgMatch![1], inkMatch![1]);
      expect(
        ratio,
        `Theme "${theme.id}" (--t-bg ${bgMatch![1]} on --t-ink ${inkMatch![1]}) has contrast ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("ColorField focus-visible accessibility", () => {
  it("exposes focus-visible outlines on swatch label, pill container, and hex input", () => {
    const onChange = vi.fn();
    render(<ColorField label="Code colour" value="#1c1c1a" onChange={onChange} />);

    const colorInput = screen.getByLabelText("Code colour colour picker");
    const swatchLabel = colorInput.closest("label");
    const pillContainer = swatchLabel?.parentElement;
    const hexInput = screen.getByLabelText("Code colour hex value");

    expect(swatchLabel).not.toBeNull();
    expect(swatchLabel?.className).toContain("has-[:focus-visible]:outline-2");
    expect(swatchLabel?.className).toContain("has-[:focus-visible]:outline-ink");
    expect(swatchLabel?.className).toContain("has-[:focus-visible]:outline-offset-2");

    expect(pillContainer).not.toBeNull();
    expect(pillContainer?.className).toContain("has-[:focus-visible]:outline-2");
    expect(pillContainer?.className).toContain("has-[:focus-visible]:outline-ink");
    expect(pillContainer?.className).toContain("has-[:focus-visible]:outline-offset-2");

    expect(hexInput.className).not.toContain("outline-none");
  });
});

describe("Accessible UI primitives", () => {
  it("Tip renders a native focusable button and toggles via click, Enter, Space, Escape, close button, and outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Tip label="Your link" text="Paste any web address people should open." />
        <button type="button">Outside target</button>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "More information about Your link" });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open by click
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Paste any web address people should open.")).toBeInTheDocument();

    // Close by Escape
    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Paste any web address people should open.")).not.toBeInTheDocument();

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
    expect(screen.getByRole("button", { name: "Copy QR code to clipboard" })).toBeInTheDocument();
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
    expect(screen.getByRole("radiogroup", { name: "Dot shape" })).toBeInTheDocument();
  });
});
