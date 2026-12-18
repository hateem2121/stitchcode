import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ColorField } from "./ui";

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
