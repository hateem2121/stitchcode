import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

describe("PreviewPanel component", () => {
  const matrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "M");
  const onAutoFix = vi.fn();

  afterEach(() => {
    vi.restoreAllMocks();
  });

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

    // Export buttons expose visible and accessible labels
    expect(screen.getByRole("button", { name: /save image/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy QR code to clipboard" })).toHaveTextContent("Copy");
    expect(screen.getByRole("button", { name: "Print QR code" })).toHaveTextContent("Print");

    // Live QR container has role="img" with descriptive aria-label
    const qrImg = screen.getByRole("img", { name: /Live QR code preview on white paper/i });
    expect(qrImg).toBeInTheDocument();

    // Scan checks container exposes aria-live="polite"
    const scanChecksHeading = screen.getByText("Scan checks");
    expect(scanChecksHeading.closest("[aria-live='polite']")).not.toBeNull();
  });

  it("exposes accessible Share button label when Web Share API is available", () => {
    const origShare = Object.getOwnPropertyDescriptor(navigator, "share");
    const origCanShare = Object.getOwnPropertyDescriptor(navigator, "canShare");
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    Object.defineProperty(navigator, "canShare", { value: vi.fn(() => true), configurable: true });

    try {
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

      const shareBtn = screen.getByRole("button", { name: "Share QR code" });
      expect(shareBtn).toBeInTheDocument();
      expect(shareBtn).toHaveTextContent("Share");
    } finally {
      if (origShare) Object.defineProperty(navigator, "share", origShare);
      else Reflect.deleteProperty(navigator, "share");
      if (origCanShare) Object.defineProperty(navigator, "canShare", origCanShare);
      else Reflect.deleteProperty(navigator, "canShare");
    }
  });

  it("opens and closes the print proof sheet using Pill actions", () => {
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

    fireEvent.click(screen.getByRole("button", { name: "Print QR code" }));
    expect(screen.getByRole("button", { name: /print this sheet/i })).toBeInTheDocument();
    const closeBtn = screen.getByRole("button", { name: /^close$/i });
    expect(closeBtn).toBeInTheDocument();

    fireEvent.click(closeBtn);
    expect(screen.queryByRole("button", { name: /print this sheet/i })).not.toBeInTheDocument();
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
});
