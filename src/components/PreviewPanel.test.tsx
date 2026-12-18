import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

const mockDecodeQR = vi.hoisted(() => vi.fn());
vi.mock("../lib/decode", () => ({
  decodeQR: (...args: unknown[]) => mockDecodeQR(...args),
}));

describe("PreviewPanel component", () => {
  const payload = "https://RUN-APPAREL.github.io/stitchcode";
  const matrix = createMatrix(payload, "M");
  const onAutoFix = vi.fn();

  afterEach(() => {
    mockDecodeQR.mockReset();
    onAutoFix.mockClear();
  });

  it("renders preview card, substrate selector, and action buttons", () => {
    mockDecodeQR.mockResolvedValue(payload);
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
    mockDecodeQR.mockResolvedValue(payload);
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

  it("shows neutral N/A with Retry when live decoder is unavailable and recovers on retry", async () => {
    const user = userEvent.setup();
    mockDecodeQR
      .mockRejectedValueOnce(new Error("WASM unavailable"))
      .mockResolvedValueOnce(payload);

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

    const naBadge = await screen.findByText("n/a", {}, { timeout: 2000 });
    expect(naBadge).toHaveClass("text-ink-muted");
    expect(naBadge).not.toHaveClass("text-danger");
    expect(screen.getByText("Live verification is unavailable in this browser")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fix it for me/i })).not.toBeInTheDocument();
    expect(screen.getByText("5/5")).toBeInTheDocument();
    expect(screen.getByText("· live n/a")).toBeInTheDocument();
    expect(screen.getByText("✓ ready to scan")).toBeInTheDocument();

    const retryBtn = screen.getByRole("button", { name: /retry/i });
    await user.click(retryBtn);

    await waitFor(() => {
      expect(mockDecodeQR).toHaveBeenCalledTimes(2);
      expect(screen.getByText("6/6")).toBeInTheDocument();
    });
    expect(screen.queryByText("n/a")).not.toBeInTheDocument();
    expect(screen.getByText(/It works! A phone camera can read it/i)).toBeInTheDocument();
  });

  it("shows red RISK and Fix it for me when QR code fails to decode", async () => {
    const user = userEvent.setup();
    mockDecodeQR.mockResolvedValue(null);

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

    const riskBadge = await screen.findByText("risk", {}, { timeout: 2000 });
    expect(riskBadge).toHaveClass("text-danger");
    expect(screen.getByText("check the notes below")).toBeInTheDocument();
    expect(screen.getByText("5/6")).toBeInTheDocument();

    const fixBtn = screen.getByRole("button", { name: /fix it for me/i });
    await user.click(fixBtn);
    expect(onAutoFix).toHaveBeenCalledTimes(1);
  });

  it("updates live SVG in place without remounting .qr-pop on payload or style edits", () => {
    mockDecodeQR.mockResolvedValue(payload);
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
    mockDecodeQR.mockResolvedValue(payload);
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
