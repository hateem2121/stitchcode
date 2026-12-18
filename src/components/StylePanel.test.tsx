import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function Harness({ initial = DEFAULT_STYLE }: { initial?: StyleState }) {
  const [style, setStyle] = useState<StyleState>(initial);
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} />
      <output data-testid="state">{JSON.stringify({ fg: style.fg, bg: style.bg, transparentBg: style.transparentBg })}</output>
    </ToastProvider>
  );
}

describe("StylePanel transparent background controls", () => {
  it("toggles transparentBg, disables Paper colour picker and Swap, and restores previous hex colour", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ ...DEFAULT_STYLE, fg: "#16336f", bg: "#eef2fb" }} />);

    const toggle = screen.getByRole("checkbox", { name: /transparent background/i });
    const paperPicker = screen.getByLabelText("Paper colour colour picker");
    const paperHex = screen.getByLabelText("Paper colour hex value");
    const swapBtn = screen.getByRole("button", { name: /swap colours/i });

    expect(toggle).not.toBeChecked();
    expect(paperPicker).toBeEnabled();
    expect(paperHex).toBeEnabled();
    expect(swapBtn).toBeEnabled();

    // Enable transparent background
    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(paperPicker).toBeDisabled();
    expect(paperHex).toBeDisabled();
    expect(swapBtn).toBeDisabled();

    const stateWhenTransparent = JSON.parse(screen.getByTestId("state").textContent!);
    expect(stateWhenTransparent).toEqual({
      fg: "#16336f",
      bg: "#eef2fb",
      transparentBg: true,
    });

    // Turn transparency back off — previous opaque paper colour is preserved
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(paperPicker).toBeEnabled();
    expect(paperHex).toHaveValue("#eef2fb");
    expect(swapBtn).toBeEnabled();
  });

  it("clears transparentBg automatically when a colour preset is clicked", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ ...DEFAULT_STYLE, transparentBg: true }} />);

    const toggle = screen.getByRole("checkbox", { name: /transparent background/i });
    expect(toggle).toBeChecked();

    await user.click(screen.getByRole("button", { name: /hot red/i }));
    expect(toggle).not.toBeChecked();

    const state = JSON.parse(screen.getByTestId("state").textContent!);
    expect(state).toEqual({
      fg: "#c22e12",
      bg: "#fff6f0",
      transparentBg: false,
    });
  });
});
