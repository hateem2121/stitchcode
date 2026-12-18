import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

describe("PreviewPanel component", () => {
  const matrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "M");
  const onAutoFix = vi.fn();

  it("renders preview card, substrate selector, export size selector, and action buttons", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    // Substrate pills
    expect(screen.getByText("White")).toBeInTheDocument();
    expect(screen.getByText("Kraft")).toBeInTheDocument();
    expect(screen.getByText("Knit")).toBeInTheDocument();

    // Export size selector in export footer
    expect(screen.getByText("Picture size for saving")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Picture size for saving" })).toHaveTextContent(
      "1024 px — printing (best)",
    );

    // Export buttons
    expect(screen.getByText("Save image")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
  });

  it("updates exportPx, SIZE WHEN SAVED, and print width readout when export size changes", async () => {
    const user = userEvent.setup();
    const onExportPxChange = vi.fn();

    function Wrapper() {
      const [style, setStyle] = useState(DEFAULT_STYLE);
      return (
        <ToastProvider>
          <PreviewPanel
            payload="https://RUN-APPAREL.github.io/stitchcode"
            matrix={matrix}
            style={style}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
            onExportPxChange={(px) => {
              onExportPxChange(px);
              setStyle((s) => ({ ...s, exportPx: px }));
            }}
          />
        </ToastProvider>
      );
    }

    render(<Wrapper />);
    expect(screen.getByText("1024 px")).toBeInTheDocument();
    expect(screen.getByText(/prints about 8\.7 cm wide/i)).toBeInTheDocument();

    const trigger = screen.getByRole("combobox", { name: "Picture size for saving" });
    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: /2048 px/i }));

    expect(onExportPxChange).toHaveBeenCalledWith(2048);
    expect(screen.getByText("2048 px")).toBeInTheDocument();
    expect(screen.getByText(/prints about 17\.3 cm wide/i)).toBeInTheDocument();
  });
});
