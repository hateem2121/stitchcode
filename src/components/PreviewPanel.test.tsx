import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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

    // Export buttons
    expect(screen.getByText("Save image")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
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
});
