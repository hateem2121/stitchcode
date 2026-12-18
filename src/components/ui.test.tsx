import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Seg } from "./ui";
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
    render(<Seg options={options} value="rounded" onChange={onChange} />);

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
    render(<Seg options={options} value="rounded" onChange={onChange} />);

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
