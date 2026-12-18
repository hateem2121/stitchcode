import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import * as qr from "../lib/qr";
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

  it("updates the live QR container in place across edits without .qr-pop and reserves aspect-square", () => {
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

    const liveWrapper = container.querySelector(".qr-live");
    expect(liveWrapper).not.toBeNull();
    expect(liveWrapper).not.toHaveClass("qr-pop");
    expect(liveWrapper).toHaveClass("aspect-square");
    expect(liveWrapper?.parentElement).toHaveClass("aspect-square");
    const initialHtml = liveWrapper?.innerHTML;

    const updatedMatrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode/updated", "H");
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode/updated"
          matrix={updatedMatrix}
          style={{ ...DEFAULT_STYLE, fg: "#16336f", dotStyle: "rounded" }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    // Same DOM node is preserved across edits (no unmount/remount flicker)
    const updatedWrapper = container.querySelector(".qr-live");
    expect(updatedWrapper).toBe(liveWrapper);
    expect(updatedWrapper?.innerHTML).not.toBe(initialHtml);
  });

  it("does not mount PrintSheet while closed and restores focus to Print it on close", async () => {
    const renderSvgSpy = vi.spyOn(qr, "renderSVG");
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

    // Only the live preview calls renderSVG while PrintSheet is closed
    expect(renderSvgSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Print proof")).not.toBeInTheDocument();

    const printBtn = screen.getByTitle("Open a ready-to-print sheet");
    fireEvent.click(printBtn);

    expect(screen.getByText("Print proof")).toBeInTheDocument();
    expect(renderSvgSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog")).toHaveClass("print-overlay");

    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => {
      expect(screen.queryByText("Print proof")).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(printBtn);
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

  it("passes a Promise<Blob> directly to ClipboardItem on copy to preserve Safari user activation", async () => {
    let resolveBlob!: (b: Blob) => void;
    const deferredBlob = new Promise<Blob>((resolve) => {
      resolveBlob = resolve;
    });
    vi.spyOn(qr, "renderCanvas").mockResolvedValue(document.createElement("canvas"));
    vi.spyOn(qr, "canvasToBlob").mockReturnValue(deferredBlob);

    const receivedItems: Array<Record<string, unknown>> = [];
    const ClipboardItemMock = vi.fn(function (
      this: Record<string, unknown>,
      items: Record<string, unknown>,
    ) {
      receivedItems.push(items);
      return items;
    });
    const writeMock = vi.fn().mockResolvedValue(undefined);

    const origClipboardItem = globalThis.ClipboardItem;
    const origClipboard = navigator.clipboard;
    Object.defineProperty(globalThis, "ClipboardItem", {
      value: ClipboardItemMock,
      configurable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { write: writeMock },
      configurable: true,
    });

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

      const copyBtn = screen.getByTitle("Copy to clipboard");
      const saveBtn = screen.getByRole("button", { name: /Save image/i });
      fireEvent.click(copyBtn);

      // ClipboardItem and clipboard.write are invoked synchronously before PNG resolves
      expect(ClipboardItemMock).toHaveBeenCalledTimes(1);
      expect(receivedItems[0]["image/png"]).toBeInstanceOf(Promise);
      expect(writeMock).toHaveBeenCalledTimes(1);

      // Duplicate clicks are prevented while export is in flight
      expect(copyBtn).toBeDisabled();
      expect(saveBtn).toBeDisabled();

      resolveBlob(new Blob(["png"], { type: "image/png" }));
      await waitFor(() => {
        expect(copyBtn).not.toBeDisabled();
      });
    } finally {
      Object.defineProperty(globalThis, "ClipboardItem", {
        value: origClipboardItem,
        configurable: true,
      });
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
      });
    }
  });

  it("falls back to awaiting the Blob when ClipboardItem rejects Promise values with TypeError", async () => {
    const pngBlob = new Blob(["png"], { type: "image/png" });
    vi.spyOn(qr, "renderCanvas").mockResolvedValue(document.createElement("canvas"));
    vi.spyOn(qr, "canvasToBlob").mockResolvedValue(pngBlob);

    const ClipboardItemMock = vi.fn(function (
      this: Record<string, unknown>,
      items: Record<string, unknown>,
    ) {
      if (items["image/png"] instanceof Promise) {
        throw new TypeError("Promise not supported");
      }
      return items;
    });
    const writeMock = vi.fn().mockResolvedValue(undefined);

    const origClipboardItem = globalThis.ClipboardItem;
    const origClipboard = navigator.clipboard;
    Object.defineProperty(globalThis, "ClipboardItem", {
      value: ClipboardItemMock,
      configurable: true,
    });
    Object.defineProperty(navigator, "clipboard", {
      value: { write: writeMock },
      configurable: true,
    });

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

      fireEvent.click(screen.getByTitle("Copy to clipboard"));

      await waitFor(() => {
        expect(writeMock).toHaveBeenCalledTimes(1);
      });
      expect(ClipboardItemMock).toHaveBeenCalledTimes(2);
      expect(ClipboardItemMock.mock.calls[1][0]["image/png"]).toBe(pngBlob);
    } finally {
      Object.defineProperty(globalThis, "ClipboardItem", {
        value: origClipboardItem,
        configurable: true,
      });
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
      });
    }
  });

  it("marks Your picture as failing with warning text when logo decode fails and wraps scan advice", () => {
    const warning = "Couldn't read that image file — try a different PNG or SVG.";
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, logo: "data:image/png;base64,corrupt" }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          logoDecodeFailed={true}
          logoWarning={warning}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    const pictureTitle = screen.getByText("Your picture");
    const pictureRow = pictureTitle.closest("li");
    expect(pictureRow).not.toBeNull();
    expect(pictureRow).toHaveTextContent("risk");
    expect(pictureRow).toHaveTextContent(warning);
    expect(pictureRow).not.toHaveTextContent("Adding your picture…");

    // Scan-check detail paragraphs wrap instead of truncating
    const detailParagraph = screen.getByText(warning);
    expect(detailParagraph).toHaveClass("break-words");
    expect(detailParagraph).not.toHaveClass("truncate");
  });
});
