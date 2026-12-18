import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

describe("PreviewPanel component", () => {
  const matrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "M");
  const onAutoFix = vi.fn();

  it("renders preview card, substrate selector, and action buttons", () => {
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

    // Export buttons
    expect(screen.getByText("Save image")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
  });

  it("updates live SVG in place without remounting .qr-pop on payload or style edits", () => {
    const { container, rerender } = render(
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

    const initialPop = container.querySelector(".qr-pop");
    expect(initialPop).toBeTruthy();
    const initialHtml = initialPop?.innerHTML;

    const updatedPayload = "https://stitchcode.run/updated";
    const updatedMatrix = createMatrix(updatedPayload, "H");
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={updatedPayload}
          matrix={updatedMatrix}
          style={{ ...DEFAULT_STYLE, fg: "#0f2a2a", dotStyle: "dots", ec: "H" }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    const updatedPop = container.querySelector(".qr-pop");
    expect(updatedPop).toBe(initialPop);
    expect(updatedPop?.innerHTML).not.toBe(initialHtml);
  });

  it("opens PrintSheet with print-overlay on dialog content, caps 2048px screen width, and dismisses on backdrop click", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, exportPx: 2048 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByTitle("Open a ready-to-print sheet"));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("print-overlay");

    const mainQr = dialog.querySelector(".print-qr") as HTMLElement | null;
    expect(mainQr).toBeTruthy();
    expect(mainQr?.style.width).toBe("17.3cm");
    expect(mainQr).toHaveClass("max-w-full");

    // Clicking inside the paper sheet should keep the modal open
    fireEvent.click(screen.getByText("RUN STITCHCODE"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // Clicking the backdrop outside the toolbar and paper sheet closes the modal
    fireEvent.click(dialog);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
