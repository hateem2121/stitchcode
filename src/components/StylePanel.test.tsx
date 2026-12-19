import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function StatefulStylePanel({
  initialStyle = DEFAULT_STYLE,
  proMode = false,
}: {
  initialStyle?: StyleState;
  proMode?: boolean;
}) {
  const [style, setStyle] = useState<StyleState>(initialStyle);
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} proMode={proMode} />
    </ToastProvider>
  );
}

describe("StylePanel progressive disclosure accordions", () => {
  it("opens Colors & shape by default and collapses secondary sections with live summary pills", () => {
    render(<StatefulStylePanel />);

    const colorsBtn = screen.getByRole("button", { name: /Colors & shape/i });
    const safetyBtn = screen.getByRole("button", { name: /Safety & border/i });
    const logoBtn = screen.getByRole("button", { name: /Your picture in the code/i });
    const exportBtn = screen.getByRole("button", { name: /Export size/i });

    expect(colorsBtn).toHaveAttribute("aria-expanded", "true");
    expect(safetyBtn).toHaveAttribute("aria-expanded", "false");
    expect(logoBtn).toHaveAttribute("aria-expanded", "false");
    expect(exportBtn).toHaveAttribute("aria-expanded", "false");

    // Live summary pills visible on collapsed headers
    expect(safetyBtn).toHaveTextContent(`Level ${DEFAULT_STYLE.ec} · ${DEFAULT_STYLE.margin} squares`);
    expect(logoBtn).toHaveTextContent("None · Upload");
    expect(exportBtn).toHaveTextContent(`${DEFAULT_STYLE.exportPx} px`);

    // Every trigger controls a valid region element
    for (const btn of [colorsBtn, safetyBtn, logoBtn, exportBtn]) {
      const panelId = btn.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      const panel = document.getElementById(panelId!);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute("role", "region");
    }

    // Toggling expands Safety & border
    fireEvent.click(safetyBtn);
    expect(safetyBtn).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(safetyBtn.getAttribute("aria-controls")!)).not.toHaveAttribute("hidden");
  });

  it("auto-expands Your picture in the code when a logo is added", () => {
    const { rerender } = render(
      <ToastProvider>
        <StylePanel style={DEFAULT_STYLE} setStyle={vi.fn()} mergePct={null} />
      </ToastProvider>,
    );

    const logoBtn = screen.getByRole("button", { name: /Your picture in the code/i });
    expect(logoBtn).toHaveAttribute("aria-expanded", "false");

    rerender(
      <ToastProvider>
        <StylePanel
          style={{ ...DEFAULT_STYLE, logo: "data:image/png;base64,AAAA" }}
          setStyle={vi.fn()}
          mergePct={null}
        />
      </ToastProvider>,
    );

    expect(logoBtn).toHaveAttribute("aria-expanded", "true");
    expect(logoBtn).toHaveTextContent(`Behind · ${Math.round(DEFAULT_STYLE.logoScale * 100)}%`);
  });

  it("auto-expands and highlights Print Pro: Frame & dot gain when proMode turns on", () => {
    const { rerender } = render(
      <ToastProvider>
        <StylePanel style={DEFAULT_STYLE} setStyle={vi.fn()} mergePct={null} proMode={false} />
      </ToastProvider>,
    );

    expect(screen.queryByRole("button", { name: /Frame & dot gain/i })).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <StylePanel style={DEFAULT_STYLE} setStyle={vi.fn()} mergePct={null} proMode={true} />
      </ToastProvider>,
    );

    const proBtn = screen.getByRole("button", { name: /Frame & dot gain/i });
    expect(proBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Ink spread \(dot gain\)/i)).toBeVisible();
  });
});
