import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function Harness({
  initial,
  proMode = false,
}: {
  initial?: Partial<StyleState>;
  proMode?: boolean;
}) {
  const [style, setStyle] = useState<StyleState>({
    ...DEFAULT_STYLE,
    ...initial,
  });
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} proMode={proMode} />
      <output data-testid="export-px">{style.exportPx}</output>
      <output data-testid="state">
        {JSON.stringify({
          fg: style.fg,
          dotStyle: style.dotStyle,
          eyeFrameStyle: style.eyeFrameStyle,
          eyeBallStyle: style.eyeBallStyle,
          frameText: style.frameText,
          frameColor: style.frameColor,
          frameTextColor: style.frameTextColor,
        })}
      </output>
    </ToastProvider>
  );
}

describe("StylePanel component", () => {
  it("supports custom PNG pixel input (3000 px), continuous slider, 5 presets, live 300 DPI readout, and 128–4096 clamping", () => {
    render(<Harness />);

    const pxInput = screen.getByLabelText("Picture size in pixels") as HTMLInputElement;
    const slider = screen.getByLabelText("Picture size slider") as HTMLInputElement;

    // Default 1024 px -> 8.7 cm at 300 DPI
    expect(pxInput.value).toBe("1024");
    expect(screen.getByText("8.7 cm at 300 DPI")).toBeInTheDocument();

    // Entering 3000 updates live DPI readout and exportPx
    fireEvent.change(pxInput, { target: { value: "3000" } });
    expect(screen.getByTestId("export-px").textContent).toBe("3000");
    expect(screen.getByText("25.4 cm at 300 DPI")).toBeInTheDocument();
    expect(slider.value).toBe("3000");

    // Quick preset pills 256, 512, 1024, 2048, 4096
    for (const preset of ["256", "512", "1024", "2048", "4096"]) {
      const btn = screen.getByRole("button", { name: preset });
      fireEvent.click(btn);
      expect(screen.getByTestId("export-px").textContent).toBe(preset);
      expect(btn).toHaveAttribute("aria-pressed", "true");
    }

    // Slider updates value
    fireEvent.change(slider, { target: { value: "1500" } });
    expect(screen.getByTestId("export-px").textContent).toBe("1500");

    // Out-of-range values clamp to [128, 4096]
    fireEvent.change(pxInput, { target: { value: "50" } });
    fireEvent.blur(pxInput);
    expect(screen.getByTestId("export-px").textContent).toBe("128");
    expect(pxInput.value).toBe("128");

    fireEvent.change(pxInput, { target: { value: "9999" } });
    fireEvent.blur(pxInput);
    expect(screen.getByTestId("export-px").textContent).toBe("4096");
    expect(pxInput.value).toBe("4096");
  });

  it("shows the PDF/EPS Latin-1 warning when frame caption contains non-Latin characters", () => {
    render(
      <Harness
        initial={{ frameStyle: "bottom", frameText: "SCAN 🧵" }}
        proMode
      />,
    );
    expect(screen.getByText(/PDF\/EPS captions use Latin-1 Helvetica/i)).toBeInTheDocument();
  });
});

describe("StylePanel — Frame & caption colors, presets, and contrast", () => {
  it("populates frameText when clicking any CTA preset chip", () => {
    render(<Harness initial={{ frameStyle: "bottom" }} proMode />);
    const input = screen.getByLabelText("Frame caption text");
    expect(input).toHaveValue("SCAN ME");

    for (const preset of ["VIEW MENU", "ORDER HERE", "GET APP", "JOIN WI-FI", "SCAN ME"]) {
      fireEvent.click(screen.getByRole("button", { name: preset }));
      expect(input).toHaveValue(preset);
    }
  });

  it("updates Frame colour independently of QR foreground colour and defaults Caption colour to Auto", () => {
    render(<Harness initial={{ frameStyle: "bottom" }} proMode />);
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
    render(
      <Harness
        initial={{ frameStyle: "bottom", frameColor: "#fef08a", frameTextColor: "#d1d5db" }}
        proMode
      />,
    );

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

  it("uses transparent background fallback and normalizes 3-char / invalid frame colors via resolveFrameColors", () => {
    const { rerender } = render(
      <Harness
        initial={{
          frameStyle: "bottom",
          transparentBg: true,
          fg: "#1c1c1a",
          bg: "#f0eedf",
          frameColor: null,
          frameTextColor: null,
        }}
        proMode
      />,
    );

    // Transparent bg falls back to #ffffff (not #f0eedf) on dark frame fill
    expect(screen.getByLabelText("Caption colour hex value")).toHaveValue("#ffffff");
    expect(screen.getByText(/Easy to read/i)).toBeInTheDocument();

    // 3-char frameColor expands and invalid frameTextColor falls back to auto dark ink on light yellow
    rerender(
      <Harness
        key="light-frame"
        initial={{
          frameStyle: "bottom",
          transparentBg: true,
          fg: "#1c1c1a",
          bg: "#ffffff",
          frameColor: "#ff0",
          frameTextColor: "not-hex",
        }}
        proMode
      />,
    );
    expect(screen.getByLabelText("Frame colour hex value")).toHaveValue("#ffff00");
    expect(screen.getByLabelText("Caption colour hex value")).toHaveValue("#1c1c1a");
    expect(screen.getByText(/Easy to read/i)).toBeInTheDocument();
  });

  it("disables both Paper colour inputs when Transparent paper is active and re-enables them on uncheck or Swap colours", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const codePicker = screen.getByLabelText("Code colour colour picker");
    const codeHex = screen.getByLabelText("Code colour hex value");
    const paperPicker = screen.getByLabelText("Paper colour colour picker");
    const paperHex = screen.getByLabelText("Paper colour hex value");
    const transparentCheckbox = screen.getByRole("checkbox", { name: /Transparent paper/i });
    const swapBtn = screen.getByRole("button", { name: /Swap colours/i });

    expect(codePicker).not.toBeDisabled();
    expect(codeHex).not.toBeDisabled();
    expect(paperPicker).not.toBeDisabled();
    expect(paperHex).not.toBeDisabled();

    // Enabling Transparent paper disables both Paper colour inputs while leaving Code colour enabled
    await user.click(transparentCheckbox);
    expect(transparentCheckbox).toBeChecked();
    expect(codePicker).not.toBeDisabled();
    expect(codeHex).not.toBeDisabled();
    expect(paperPicker).toBeDisabled();
    expect(paperHex).toBeDisabled();

    // Tab from Code colour hex value skips disabled Paper colour inputs and lands on Swap colours
    (codeHex as HTMLInputElement).focus();
    await user.tab();
    expect(document.activeElement).toBe(swapBtn);

    // Quick colours preset updates displayed Paper colour hex while keeping inputs disabled
    await user.click(screen.getByRole("button", { name: /Deep blue/i }));
    expect(paperHex).toHaveValue("#eef2fb");
    expect(paperPicker).toBeDisabled();
    expect(paperHex).toBeDisabled();

    // Unchecking Transparent paper re-enables both Paper colour inputs
    await user.click(transparentCheckbox);
    expect(transparentCheckbox).not.toBeChecked();
    expect(paperPicker).not.toBeDisabled();
    expect(paperHex).not.toBeDisabled();

    // Re-enabling Transparent paper then clicking Swap colours resets transparentBg and re-enables Paper colour
    await user.click(transparentCheckbox);
    expect(paperPicker).toBeDisabled();
    expect(paperHex).toBeDisabled();

    await user.click(swapBtn);
    expect(transparentCheckbox).not.toBeChecked();
    expect(paperPicker).not.toBeDisabled();
    expect(paperHex).not.toBeDisabled();
  });
});

describe("StylePanel — Dot shape, Eye frame, Eye ball swatches and Match toggle", () => {
  it("renders 7 Dot shape, 5 Eye frame, and 5 Eye ball swatch buttons with aria-pressed state", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const dotGroup = screen.getByRole("group", { name: "Dot shape" });
    const frameGroup = screen.getByRole("group", { name: "Eye frame" });
    const ballGroup = screen.getByRole("group", { name: "Eye ball" });

    expect(within(dotGroup).getAllByRole("button")).toHaveLength(7);
    expect(within(frameGroup).getAllByRole("button")).toHaveLength(5);
    expect(within(ballGroup).getAllByRole("button")).toHaveLength(5);

    // Defaults: Square pressed in all three groups
    expect(within(dotGroup).getByRole("button", { name: "Square" })).toHaveAttribute("aria-pressed", "true");
    expect(within(frameGroup).getByRole("button", { name: "Square" })).toHaveAttribute("aria-pressed", "true");
    expect(within(ballGroup).getByRole("button", { name: "Square" })).toHaveAttribute("aria-pressed", "true");

    // Independent selection: Dots + Leaf frame + Dot ball
    await user.click(within(dotGroup).getByRole("button", { name: "Dots" }));
    await user.click(within(frameGroup).getByRole("button", { name: "Leaf" }));
    await user.click(within(ballGroup).getByRole("button", { name: "Dot" }));

    const state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.dotStyle).toBe("dots");
    expect(state.eyeFrameStyle).toBe("leaf");
    expect(state.eyeBallStyle).toBe("dot");
    expect(within(dotGroup).getByRole("button", { name: "Dots" })).toHaveAttribute("aria-pressed", "true");
    expect(within(frameGroup).getByRole("button", { name: "Leaf" })).toHaveAttribute("aria-pressed", "true");
    expect(within(ballGroup).getByRole("button", { name: "Dot" })).toHaveAttribute("aria-pressed", "true");
  });

  it("syncs Eye frame and Eye ball when Match toggle is enabled", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ eyeFrameStyle: "leaf", eyeBallStyle: "dot" }} />);

    const frameGroup = screen.getByRole("group", { name: "Eye frame" });
    const ballGroup = screen.getByRole("group", { name: "Eye ball" });
    const matchBtn = screen.getByRole("button", { name: "Match" });

    expect(matchBtn).toHaveAttribute("aria-pressed", "false");

    // Enabling Match immediately syncs Eye ball to match Eye frame (leaf -> leaf)
    await user.click(matchBtn);
    expect(matchBtn).toHaveAttribute("aria-pressed", "true");
    let state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.eyeFrameStyle).toBe("leaf");
    expect(state.eyeBallStyle).toBe("leaf");

    // Selecting Circle frame syncs Eye ball to Dot
    await user.click(within(frameGroup).getByRole("button", { name: "Circle" }));
    state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.eyeFrameStyle).toBe("circle");
    expect(state.eyeBallStyle).toBe("dot");

    // Selecting Rounded ball syncs Eye frame to Rounded
    await user.click(within(ballGroup).getByRole("button", { name: "Rounded" }));
    state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.eyeFrameStyle).toBe("rounded");
    expect(state.eyeBallStyle).toBe("rounded");

    // Turning Match off allows independent changes again
    await user.click(matchBtn);
    expect(matchBtn).toHaveAttribute("aria-pressed", "false");
    await user.click(within(ballGroup).getByRole("button", { name: "Diamond" }));
    state = JSON.parse(screen.getByTestId("state").textContent ?? "{}");
    expect(state.eyeFrameStyle).toBe("rounded");
    expect(state.eyeBallStyle).toBe("diamond");
  });
});
