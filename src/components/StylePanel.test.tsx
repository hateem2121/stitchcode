import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { ToastProvider } from "./ui";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";

function Harness({ initial }: { initial?: Partial<StyleState> }) {
  const [style, setStyle] = useState<StyleState>({
    ...DEFAULT_STYLE,
    frameStyle: "bottom",
    ...initial,
  });
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} proMode />
      <output data-testid="state">{JSON.stringify({
        fg: style.fg,
        frameText: style.frameText,
        frameColor: style.frameColor,
        frameTextColor: style.frameTextColor,
      })}</output>
    </ToastProvider>
  );
}

describe("StylePanel — Frame & caption colors, presets, and contrast", () => {
  it("populates frameText when clicking any CTA preset chip", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Frame caption text");
    expect(input).toHaveValue("SCAN ME");

    for (const preset of ["VIEW MENU", "ORDER HERE", "GET APP", "JOIN WI-FI", "SCAN ME"]) {
      fireEvent.click(screen.getByRole("button", { name: preset }));
      expect(input).toHaveValue(preset);
    }
  });

  it("updates Frame colour independently of QR foreground colour and defaults Caption colour to Auto", () => {
    render(<Harness />);
    const frameHex = screen.getByLabelText("Frame colour hex value");
    fireEvent.change(frameHex, { target: { value: "#c22e12" } });

    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.fg).toBe("#1c1c1a");
    expect(state.frameColor).toBe("#c22e12");
    expect(state.frameTextColor).toBeNull();
    expect(screen.getByRole("button", { name: /^Auto$/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Easy to read/i)).toBeInTheDocument();
  });

  it("warns when caption-to-frame contrast drops below 4.5:1 and restores Auto ink on reset", () => {
    render(<Harness initial={{ frameColor: "#fef08a", frameTextColor: "#d1d5db" }} />);

    expect(screen.getByText(/Low caption contrast/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Auto$/i })).toHaveAttribute("aria-pressed", "false");

    const resetBtn = screen.getByRole("button", { name: /Reset to Auto/i });
    fireEvent.click(resetBtn);

    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.frameTextColor).toBeNull();
    expect(screen.queryByText(/Low caption contrast/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Easy to read/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Auto$/i })).toHaveAttribute("aria-pressed", "true");
  });
});
