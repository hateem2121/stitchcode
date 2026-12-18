import { afterEach, describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import DOMPurify from "dompurify";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import * as qr from "../lib/qr";
import * as decodeLib from "../lib/decode";
import { ToastProvider } from "./ui";

vi.mock("../lib/qr", { spy: true });
vi.mock("../lib/decode", { spy: true });

describe("PreviewPanel component", () => {
  const payload = "https://RUN-APPAREL.github.io/stitchcode";
  const matrix = qr.createMatrix(payload, "M");
  const onAutoFix = vi.fn();

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("renders preview card, substrate selector, and action buttons", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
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

  it("avoids redundant SVG renders, sanitizations, and decodes while PrintSheet is closed", async () => {
    vi.useFakeTimers();
    const mockCanvas = document.createElement("canvas");
    mockCanvas.width = 768;
    mockCanvas.height = 768;
    const renderSvgSpy = vi.mocked(qr.renderSVG);
    const renderCanvasSpy = vi.mocked(qr.renderCanvas).mockResolvedValue(mockCanvas);
    const decodeSpy = vi.mocked(decodeLib.decodeQR).mockResolvedValue(payload);
    const sanitizeSpy = vi.spyOn(DOMPurify, "sanitize");

    renderSvgSpy.mockClear();
    renderCanvasSpy.mockClear();
    decodeSpy.mockClear();
    sanitizeSpy.mockClear();

    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    // Initial mount through decode completion: PrintSheet is closed so only the live preview renders.
    expect(screen.getByText(/It works! A phone camera can read it/)).toBeInTheDocument();
    expect(renderSvgSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(1);
    expect(decodeSpy).toHaveBeenCalledTimes(1);

    // Changing exportPx does not affect preview SVG or 768px decode canvas.
    renderSvgSpy.mockClear();
    sanitizeSpy.mockClear();
    renderCanvasSpy.mockClear();
    decodeSpy.mockClear();

    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, exportPx: 2048 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(renderSvgSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(0);
    expect(decodeSpy).toHaveBeenCalledTimes(0);

    // Switching substrate does not re-render SVG or re-run decode.
    fireEvent.click(screen.getByRole("button", { name: "Kraft" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(renderSvgSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(0);
    expect(decodeSpy).toHaveBeenCalledTimes(0);

    // Editing logoBrightness skips synchronous work until useLogoGrid delivers a new logoGrid.
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, exportPx: 2048, logoBrightness: 1.8 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(renderSvgSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(0);
    expect(decodeSpy).toHaveBeenCalledTimes(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(renderSvgSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(0);
    expect(decodeSpy).toHaveBeenCalledTimes(0);

    // Once the updated logoGrid arrives, preview SVG and decode run once.
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, exportPx: 2048, logoBrightness: 1.8 }}
          filenameBase="stitchcode-test"
          logoGrid={new Uint8Array(15 * 15).fill(1)}
          logoN={5}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(renderSvgSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(1);
    expect(decodeSpy).toHaveBeenCalledTimes(1);
  });

  it("renders sanitized proof SVG when PrintSheet opens and skips renderSVG on exportPx change", () => {
    const renderSvgSpy = vi.mocked(qr.renderSVG);
    const sanitizeSpy = vi.spyOn(DOMPurify, "sanitize");

    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    renderSvgSpy.mockClear();
    sanitizeSpy.mockClear();

    fireEvent.click(screen.getByTitle("Open a ready-to-print sheet"));

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(renderSvgSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(dialog.querySelectorAll(".qr-live svg").length).toBe(2);
    expect(screen.getByText("8.7 × 8.7 cm — your chosen size")).toBeInTheDocument();

    renderSvgSpy.mockClear();
    sanitizeSpy.mockClear();

    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, exportPx: 2048 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("17.3 × 17.3 cm — your chosen size")).toBeInTheDocument();
    expect(renderSvgSpy).toHaveBeenCalledTimes(0);
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
  });

  it("updates live preview without re-running decode when margin changes between 0 and 4", async () => {
    vi.useFakeTimers();
    const mockCanvas = document.createElement("canvas");
    mockCanvas.width = 768;
    mockCanvas.height = 768;
    const renderSvgSpy = vi.mocked(qr.renderSVG);
    const renderCanvasSpy = vi.mocked(qr.renderCanvas).mockResolvedValue(mockCanvas);
    const decodeSpy = vi.mocked(decodeLib.decodeQR).mockResolvedValue(payload);
    const sanitizeSpy = vi.spyOn(DOMPurify, "sanitize");

    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, margin: 2 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    renderSvgSpy.mockClear();
    sanitizeSpy.mockClear();
    renderCanvasSpy.mockClear();
    decodeSpy.mockClear();

    rerender(
      <ToastProvider>
        <PreviewPanel
          payload={payload}
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, margin: 4 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });

    expect(renderSvgSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(renderCanvasSpy).toHaveBeenCalledTimes(0);
    expect(decodeSpy).toHaveBeenCalledTimes(0);
  });
});
