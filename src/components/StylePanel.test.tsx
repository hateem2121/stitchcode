import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function Harness({
  initial = DEFAULT_STYLE,
  mergePct = null,
  logoWarning = null,
}: {
  initial?: StyleState;
  mergePct?: number | null;
  logoWarning?: string | null;
}) {
  const [style, setStyle] = useState<StyleState>(initial);
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={mergePct} logoWarning={logoWarning} />
    </ToastProvider>
  );
}

describe("StylePanel component", () => {
  it("keeps safety level and blank border collapsed under Advanced styling by default", () => {
    render(<Harness />);

    const trigger = screen.getByRole("button", { name: /Advanced styling/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveTextContent("Safety Q · Border 4");
    expect(screen.queryByText("Safety level")).not.toBeInTheDocument();
    expect(screen.queryByText("Blank border")).not.toBeInTheDocument();

    // Expanding reveals both controls
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Safety level")).toBeInTheDocument();
    expect(screen.getByText("Blank border")).toBeInTheDocument();
  });

  it("reveals primary logo controls and keeps fine-tuning controls collapsed under Logo adjustments", () => {
    render(
      <Harness
        initial={{ ...DEFAULT_STYLE, logo: "data:image/png;base64,iVBORw0KGgo=" }}
      />,
    );

    expect(screen.getByText("Mix style")).toBeInTheDocument();
    expect(screen.getByText("How big")).toBeInTheDocument();

    const trigger = screen.getByRole("button", { name: /Logo adjustments/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("How dark")).not.toBeInTheDocument();
    expect(screen.queryByText("Contrast")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("How dark")).toBeInTheDocument();
    expect(screen.getByText("Brightness")).toBeInTheDocument();
    expect(screen.getByText("Contrast")).toBeInTheDocument();
    expect(screen.getByText("Fade")).toBeInTheDocument();
    expect(screen.getByText("Picture style")).toBeInTheDocument();
    expect(screen.queryByText("Pop")).not.toBeInTheDocument();
  });

  it("auto-expands Advanced styling when margin drops below 4 squares", () => {
    const { rerender } = render(
      <ToastProvider>
        <StylePanel style={DEFAULT_STYLE} setStyle={() => {}} mergePct={null} />
      </ToastProvider>,
    );

    const trigger = screen.getByRole("button", { name: /Advanced styling/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    rerender(
      <ToastProvider>
        <StylePanel style={{ ...DEFAULT_STYLE, margin: 2 }} setStyle={() => {}} mergePct={null} />
      </ToastProvider>,
    );

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Too thin — scanners need at least 4 squares/i)).toBeInTheDocument();
  });

  it("auto-expands Advanced styling when inlay mode has safety level below H", () => {
    render(
      <Harness
        initial={{
          ...DEFAULT_STYLE,
          logo: "data:image/png;base64,iVBORw0KGgo=",
          logoMode: "inlay",
          ec: "Q",
        }}
      />,
    );

    const trigger = screen.getByRole("button", { name: /Advanced styling/i });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Safety level")).toBeInTheDocument();
  });

  it("auto-expands Logo adjustments when a logo warning is present", () => {
    render(
      <Harness
        initial={{ ...DEFAULT_STYLE, logo: "data:image/png;base64,iVBORw0KGgo=" }}
        logoWarning="Try lowering the threshold so the mark shows up."
      />,
    );

    const trigger = screen.getByRole("button", { name: /Logo adjustments/i });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Contrast")).toBeInTheDocument();
  });

  it("disables Reset style at defaults and restores DEFAULT_STYLE when clicked", () => {
    render(<Harness />);

    const resetBtn = screen.getByRole("button", { name: /Reset style/i });
    expect(resetBtn).toBeDisabled();

    // Pick a different color preset
    fireEvent.click(screen.getByRole("button", { name: "Hot red" }));
    expect(resetBtn).toBeEnabled();

    // Reset restores defaults and shows toast
    fireEvent.click(resetBtn);
    expect(resetBtn).toBeDisabled();
    expect(screen.getByText("Style reset to defaults")).toBeInTheDocument();
  });

  it("does not render export size selector inside StylePanel", () => {
    render(<Harness />);
    expect(screen.queryByText("Picture size for saving")).not.toBeInTheDocument();
    expect(screen.queryByText("Export size")).not.toBeInTheDocument();
  });
});
