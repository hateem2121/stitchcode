import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

    // Export buttons & accessible labels
    expect(screen.getByText("Save image")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy QR code to clipboard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print QR code" })).toBeInTheDocument();

    // Live QR container has role="img" with descriptive aria-label
    const qrImg = screen.getByRole("img", { name: /Live QR code preview on white paper/i });
    expect(qrImg).toBeInTheDocument();

    // Scan checks container exposes aria-live="polite"
    const scanChecksHeading = screen.getByText("Scan checks");
    expect(scanChecksHeading.closest("[aria-live='polite']")).not.toBeNull();
  });

  it("toggles the touch-friendly Magnify loupe and repositions lens on pointer interaction", async () => {
    const user = userEvent.setup();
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

    const magnifyBtn = screen.getByRole("button", { name: /Magnify QR code/i });
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();

    await user.click(magnifyBtn);
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();

    // Tap / drag on QR preview moves the lens without hiding it on pointer leave
    const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
    fireEvent.pointerDown(qrImg, { clientX: 40, clientY: 50, pointerType: "touch" });
    fireEvent.pointerLeave(qrImg);
    expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();

    // Toggle off hides the lens
    await user.click(magnifyBtn);
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
  });

  it("renders batch ZIP export controls, progress bar, and cancel button in Bulk mode", () => {
    const onExportZip = vi.fn();
    const onCancelExport = vi.fn();

    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://example.com/badge-1"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          bulk={{
            activeRowNumber: 2,
            activeLabel: "badge-ada",
            totalRows: 10,
            validCount: 9,
            errorCount: 1,
            skippedCount: 0,
            exporting: true,
            exportFormat: "png",
            progress: { completed: 5, total: 9, phase: "rendering" },
            onExportZip,
            onCancelExport,
          }}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("Download ZIP (PNG)")).toBeInTheDocument();
    expect(screen.getByText("Download ZIP (SVG)")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "5");
    expect(screen.getByText("Cancel")).toBeInTheDocument();
    expect(screen.getByText(/Proofing row #2 of 10 · badge-ada/)).toBeInTheDocument();
  });
});
