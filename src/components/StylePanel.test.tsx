import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE } from "../lib/style";
import { SAMPLE_LOGO_URL } from "../lib/sample";
import { ToastProvider } from "./ui";

describe("StylePanel accessibility labels and groups", () => {
  it("associates color, select, slider, and group controls with their visible labels", () => {
    render(
      <ToastProvider>
        <StylePanel style={DEFAULT_STYLE} setStyle={vi.fn()} mergePct={null} />
      </ToastProvider>,
    );

    expect(screen.getByLabelText("Code colour")).toHaveValue(DEFAULT_STYLE.fg);
    expect(screen.getByLabelText("Paper colour")).toHaveValue(DEFAULT_STYLE.bg);
    expect(screen.getByLabelText("Blank border")).toHaveAttribute("type", "range");
    expect(screen.getByRole("combobox", { name: "Safety level" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Picture size for saving" })).toBeInTheDocument();

    expect(screen.getByRole("group", { name: "Quick colours" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Dot shape" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Corner squares" })).toBeInTheDocument();
  });

  it("exposes named radiogroups and slider labels when a logo is merged", () => {
    render(
      <ToastProvider>
        <StylePanel
          style={{ ...DEFAULT_STYLE, logo: SAMPLE_LOGO_URL }}
          setStyle={vi.fn()}
          mergePct={18}
        />
      </ToastProvider>,
    );

    expect(screen.getByRole("radiogroup", { name: "Mix style" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Picture style" })).toBeInTheDocument();
    expect(screen.getByLabelText("How big")).toHaveAttribute("type", "range");
    expect(screen.getByLabelText("How dark")).toHaveAttribute("type", "range");
    expect(screen.getByLabelText("Brightness")).toHaveAttribute("type", "range");
    expect(screen.getByLabelText("Pop")).toHaveAttribute("type", "range");
    expect(screen.getByLabelText("Fade")).toHaveAttribute("type", "range");
  });
});
