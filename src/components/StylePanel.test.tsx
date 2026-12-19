import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function StylePanelHarness({ initial }: { initial?: Partial<StyleState> }) {
  const [style, setStyle] = useState<StyleState>({ ...DEFAULT_STYLE, ...initial });
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} />
    </ToastProvider>
  );
}

describe("StylePanel Quick colours & Transparent paper interactions", () => {
  it("clears pressed state from all Quick colours pills when Transparent paper is checked", async () => {
    const user = userEvent.setup();
    render(<StylePanelHarness />);

    const classicBlack = screen.getByRole("button", { name: "Classic black" });
    expect(classicBlack).toHaveAttribute("aria-pressed", "true");

    const transparentCheckbox = screen.getByRole("checkbox", { name: /Transparent paper/i });
    await user.click(transparentCheckbox);

    expect(transparentCheckbox).toBeChecked();
    for (const presetName of [
      "Classic black",
      "Hot red",
      "Deep blue",
      "Forest green",
      "Chocolate",
      "Cool grey",
      "Honey",
      "Ocean",
    ]) {
      expect(screen.getByRole("button", { name: presetName })).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("unchecks Transparent paper, restores Paper colour control, and presses Ocean when clicking Ocean in transparent mode", async () => {
    const user = userEvent.setup();
    render(<StylePanelHarness initial={{ fg: "#7a4a00", bg: "#ffe9b8", transparentBg: true }} />);

    const transparentCheckbox = screen.getByRole("checkbox", { name: /Transparent paper/i });
    const oceanBtn = screen.getByRole("button", { name: "Ocean" });
    const honeyBtn = screen.getByRole("button", { name: "Honey" });

    expect(transparentCheckbox).toBeChecked();
    expect(honeyBtn).toHaveAttribute("aria-pressed", "false");
    expect(oceanBtn).toHaveAttribute("aria-pressed", "false");

    await user.click(oceanBtn);

    expect(transparentCheckbox).not.toBeChecked();
    expect(oceanBtn).toHaveAttribute("aria-pressed", "true");
    // Paper colour wrapper should no longer have pointer-events-none
    const paperColourLabel = screen.getByText("Paper colour");
    expect(paperColourLabel.closest(".pointer-events-none")).toBeNull();
  });
});
