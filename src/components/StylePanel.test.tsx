import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

function Harness({
  initial = DEFAULT_STYLE,
  proMode = false,
}: {
  initial?: StyleState;
  proMode?: boolean;
}) {
  const [style, setStyle] = useState<StyleState>(initial);
  return (
    <ToastProvider>
      <StylePanel style={style} setStyle={setStyle} mergePct={null} proMode={proMode} />
      <output data-testid="export-px">{style.exportPx}</output>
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
        initial={{ ...DEFAULT_STYLE, frameStyle: "bottom", frameText: "SCAN 🧵" }}
        proMode
      />,
    );
    expect(screen.getByText(/PDF\/EPS captions use Latin-1 Helvetica/i)).toBeInTheDocument();
  });
});
