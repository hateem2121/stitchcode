import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Seg } from "./ui";

describe("Seg component", () => {
  const options = [
    { value: "square" as const, label: "Square" },
    { value: "rounded" as const, label: "Rounded" },
    { value: "dots" as const, label: "Dots" },
  ];

  it("renders active option with text-bg over the bg-ink pill and WAI-ARIA radio attributes", () => {
    const onChange = vi.fn();
    render(<Seg value="rounded" onChange={onChange} options={options} />);

    const group = screen.getByRole("radiogroup");
    expect(group).toBeInTheDocument();

    const square = screen.getByRole("radio", { name: "Square" });
    const rounded = screen.getByRole("radio", { name: "Rounded" });
    const dots = screen.getByRole("radio", { name: "Dots" });

    expect(rounded).toHaveAttribute("aria-checked", "true");
    expect(rounded).toHaveAttribute("tabindex", "0");
    expect(rounded.className).toContain("text-bg");
    expect(rounded.className).not.toContain("text-accent-ink");
    expect(rounded.querySelector(".bg-ink")).not.toBeNull();

    for (const inactive of [square, dots]) {
      expect(inactive).toHaveAttribute("aria-checked", "false");
      expect(inactive).toHaveAttribute("tabindex", "-1");
      expect(inactive.className).toContain("text-ink-dim");
      expect(inactive.querySelector(".bg-ink")).toBeNull();
    }
  });

  it("calls onChange when an option is clicked", () => {
    const onChange = vi.fn();
    render(<Seg value="square" onChange={onChange} options={options} />);

    fireEvent.click(screen.getByRole("radio", { name: "Dots" }));
    expect(onChange).toHaveBeenCalledWith("dots");
  });

  it("supports arrow-key, Home, and End navigation with roving focus", () => {
    const onChange = vi.fn();
    render(<Seg value="square" onChange={onChange} options={options} />);

    const group = screen.getByRole("radiogroup");
    const rounded = screen.getByRole("radio", { name: "Rounded" });
    const dots = screen.getByRole("radio", { name: "Dots" });

    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("rounded");
    expect(document.activeElement).toBe(rounded);

    fireEvent.keyDown(group, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("dots");
    expect(document.activeElement).toBe(dots);

    fireEvent.keyDown(group, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("dots");

    fireEvent.keyDown(group, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("square");
  });
});
