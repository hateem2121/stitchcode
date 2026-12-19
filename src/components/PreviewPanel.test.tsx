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
    expect(screen.queryByText(/4-square blank border/i)).not.toBeInTheDocument();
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

  it("gates exports and shows blocked preview when validationErrors is non-empty", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="WIFI:T:WPA;S:;P:;;"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          validationErrors={["Network name (SSID) is required", "Password required for WPA / WEP"]}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("fix errors to export")).toBeInTheDocument();
    expect(
      screen.getByText("Fix the highlighted fields above to generate your code."),
    ).toBeInTheDocument();
    expect(screen.getByText("Network name (SSID) is required")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeDisabled();
    expect(screen.getByTitle("Copy to clipboard")).toBeDisabled();
    expect(screen.getByTitle("Open a ready-to-print sheet")).toBeDisabled();
  });

  it("displays quiet-zone export notice when margin is below 4 squares", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, margin: 2 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText(/4-square blank border for scan safety/i)).toBeInTheDocument();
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

  it("displays per-Reed-Solomon-block inlay budget instead of flat area folklore", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, logo: "data:image/png;base64,AAAA", logoMode: "inlay", ec: "H" }}
          filenameBase="stitchcode-test"
          logoGrid={new Uint8Array(49)}
          logoN={7}
          inlaySafety={{ worstBlockPct: 48.2, ok: true, reason: null }}
          inlayClamped={true}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/48% of weakest correction block/i)).toBeInTheDocument();
  });

  it("evaluates transparent background contrast against active substrate and shows Save PDF in Print Pro mode", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, transparentBg: true }}
          setStyle={vi.fn()}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );
    expect(screen.getByText(/Transparent export/i)).toBeInTheDocument();
    expect(screen.getByText(/Save PDF/i)).toBeInTheDocument();
    expect(screen.getByText(/Crop marks/i)).toBeInTheDocument();
  });

  it("renders transparency checkerboard in preview viewport and loupe lens when transparentBg is enabled on white substrate", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, transparentBg: true }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    const viewport = container.querySelector(".scan-sweep");
    expect(viewport).toHaveClass("bg-checkerboard");
    expect(screen.getByText(/transparent · paper/i)).toBeInTheDocument();

    // Opening the loupe lens also applies the transparency checkerboard
    await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
    const lens = screen.getByTestId("qr-loupe-lens");
    expect(lens).toHaveClass("bg-checkerboard");

    // Switching to Kraft substrate switches away from checkerboard to kraft texture
    await user.click(screen.getByRole("button", { name: "Kraft" }));
    expect(viewport).not.toHaveClass("bg-checkerboard");
    expect(viewport).toHaveClass("sub-kraft");
    expect(lens).not.toHaveClass("bg-checkerboard");
  });

  it("unifies 25mm Print Pro rectangular dimensions across spec cell, scan check, export footer, and PrintSheet", () => {
    const denseMatrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "Q");
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={denseMatrix}
          style={{ ...DEFAULT_STYLE, frameStyle: "box", frameText: "SCAN ME", pdfWidthMm: 25, exportPx: 1024 }}
          setStyle={vi.fn()}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    // Spec cell shows unified rectangular cm + mm & PNG px
    expect(screen.getByText("25 × 28 mm · 1024 px PNG")).toBeInTheDocument();

    // Print size scan check evaluates against active 2.5 × 2.8 cm target, not hardcoded 5 cm
    expect(screen.getByText(/At 2\.5 × 2\.8 cm, each square prints/i)).toBeInTheDocument();
    expect(screen.queryByText(/At 5 cm across/i)).not.toBeInTheDocument();

    // Export footer matches active rectangular Print Pro target
    expect(screen.getByText(/Prints at/i)).toHaveTextContent("Prints at 2.5 × 2.8 cm");

    // PrintSheet renders rectangular width and label matching layoutMetrics
    fireEvent.click(screen.getByTitle("Open a ready-to-print sheet"));
    const dialog = screen.getByRole("dialog");
    const mainQr = dialog.querySelector(".print-qr") as HTMLElement | null;
    expect(mainQr?.style.width).toBe("2.5cm");
    expect(screen.getByText("2.5 × 2.8 cm — your chosen size")).toBeInTheDocument();
    expect(screen.getByText(/Minimum check — 2\.0 × 2\.2 cm/i)).toBeInTheDocument();
  });

  it("renders the magnifier hint in a dedicated footer row outside the QR preview wrapper", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, frameStyle: "box", frameText: "SCAN ME" }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
    const footer = screen.getByTestId("qr-magnify-footer");
    expect(qrImg.parentElement?.contains(footer)).toBe(false);

    await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
    const hint = screen.getByText("tap or drag to move");
    expect(footer.contains(hint)).toBe(true);
    expect(hint.className).not.toContain("absolute");
  });
});
