import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

vi.mock("../lib/decode", () => ({
  decodeQR: vi.fn(),
}));

vi.mock("../lib/qr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/qr")>();
  return {
    ...actual,
    renderCanvas: vi.fn(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      return canvas;
    }),
  };
});

import { decodeQR } from "../lib/decode";

const mockedDecodeQR = vi.mocked(decodeQR);

function renderPreview(props: {
  payload?: string;
  style?: Partial<StyleState>;
  logoN?: number;
  onAutoFix?: (ctx: { decodeFailed: boolean }) => void;
  ec?: "L" | "M" | "Q" | "H";
}) {
  const payload = props.payload ?? "https://RUN-APPAREL.github.io/stitchcode";
  const style: StyleState = { ...DEFAULT_STYLE, ...props.style };
  const matrix = createMatrix(payload, props.ec ?? style.ec);
  const onAutoFix = props.onAutoFix ?? vi.fn();

  const view = render(
    <ToastProvider>
      <PreviewPanel
        payload={payload}
        matrix={matrix}
        style={style}
        filenameBase="stitchcode-test"
        logoGrid={null}
        logoN={props.logoN ?? 0}
        onAutoFix={onAutoFix}
      />
    </ToastProvider>,
  );

  return { ...view, onAutoFix, matrix };
}

describe("PreviewPanel component", () => {
  beforeEach(() => {
    mockedDecodeQR.mockReset();
    mockedDecodeQR.mockResolvedValue("https://RUN-APPAREL.github.io/stitchcode");
  });

  it("renders preview card, substrate selector, and action buttons", () => {
    renderPreview({});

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
    renderPreview({});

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

  it("hides Fix it for me when all checks pass", () => {
    renderPreview({});
    expect(screen.queryByRole("button", { name: /fix it for me/i })).not.toBeInTheDocument();
  });

  it("shows Fix it for me for a thin border and calls onAutoFix with decodeFailed: false", () => {
    const { onAutoFix } = renderPreview({ style: { margin: 2 } });

    const btn = screen.getByRole("button", { name: /fix it for me/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onAutoFix).toHaveBeenCalledWith({ decodeFailed: false });
  });

  it("shows Fix it for me for inverted colours", () => {
    const { onAutoFix } = renderPreview({
      style: { fg: "#ffffff", bg: "#1c1c1a" },
    });

    const btn = screen.getByRole("button", { name: /fix it for me/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onAutoFix).toHaveBeenCalledWith({ decodeFailed: false });
  });

  it("shows Fix it for me for low contrast colours", () => {
    const { onAutoFix } = renderPreview({
      style: { fg: "#aaaaaa", bg: "#ffffff" },
    });

    const btn = screen.getByRole("button", { name: /fix it for me/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onAutoFix).toHaveBeenCalledWith({ decodeFailed: false });
  });

  it("shows Fix it for me for an unsafe inlay logo", () => {
    const { onAutoFix } = renderPreview({
      style: {
        logo: "data:image/png;base64,iVBORw0KGgo=",
        logoMode: "inlay",
        ec: "Q",
      },
      logoN: 5,
    });

    const btn = screen.getByRole("button", { name: /fix it for me/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onAutoFix).toHaveBeenCalledWith({ decodeFailed: false });
  });

  it("stays hidden when only non-fixable checks fail (Link safety / Print size / How busy it is)", () => {
    // http:// fails Link safety; long payload fails Print size and How busy it is (version > 20)
    const longHttpPayload = `http://example.com/${"a".repeat(750)}`;
    mockedDecodeQR.mockResolvedValue(longHttpPayload);

    renderPreview({
      payload: longHttpPayload,
      style: { ec: "L" },
    });

    expect(screen.getByText("Link safety")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fix it for me/i })).not.toBeInTheDocument();
  });

  it("shows Fix it for me when live decode fails and passes decodeFailed: true", async () => {
    mockedDecodeQR.mockResolvedValue(null);

    const { onAutoFix } = renderPreview({});

    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: /fix it for me/i })).toBeInTheDocument();
      },
      { timeout: 2000 },
    );

    fireEvent.click(screen.getByRole("button", { name: /fix it for me/i }));
    expect(onAutoFix).toHaveBeenCalledWith({ decodeFailed: true });
  });

  it("updates live SVG in place without remounting .qr-pop on payload or style edits", () => {
    const { container, rerender, onAutoFix } = renderPreview({});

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
    renderPreview({ style: { exportPx: 2048 } });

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
