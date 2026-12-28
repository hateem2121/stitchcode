import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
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
    expect(screen.getByText("Save PNG")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
    expect(screen.queryByText(/4-square blank border/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy PNG to clipboard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print it (QR code)" })).toBeInTheDocument();
    expect(screen.getByTestId("qr-destination-box")).toBeInTheDocument();
    expect(screen.getByTestId("print-ruler-bar")).toBeInTheDocument();

    // Live QR container has role="img" with descriptive aria-label
    const qrImg = screen.getByRole("img", { name: /Live QR code preview on white paper/i });
    expect(qrImg).toBeInTheDocument();

    // Scoped SR-only verdict region exposes aria-live="polite" and collapsible Scan checks toggle is present
    expect(screen.getByText("Scan checks")).toBeInTheDocument();
    const liveRegion = document.querySelector("#preview [aria-live='polite'][aria-atomic='true']");
    expect(liveRegion).not.toBeNull();
  });

  it("renders batch sample-row switcher and adapted footer when batchContext is provided", async () => {
    const user = userEvent.setup();
    const onSelectRow = vi.fn();

    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://example.com/tag/TEE-BLK-S"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="TEE-BLK-S"
          logoGrid={null}
          logoN={0}
          proMode
          batchContext={{
            hasRows: true,
            rowIndex: 0,
            totalRows: 3,
            filename: "TEE-BLK-S",
            captionOverride: "SCAN FOR CARE",
            onSelectRow,
          }}
        />
      </ToastProvider>,
    );

    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 1 of 3 · TEE-BLK-S");
    expect(screen.getByTestId("batch-row-caption")).toHaveTextContent("SCAN FOR CARE");
    expect(screen.getByTestId("preview-batch-footer")).toBeInTheDocument();
    expect(screen.queryByTestId("preview-export-dock")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save image/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next sample row" }));
    expect(onSelectRow).toHaveBeenLastCalledWith(1);

    await user.click(screen.getByRole("button", { name: "Previous sample row" }));
    expect(onSelectRow).toHaveBeenLastCalledWith(2);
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

    expect(screen.getByText("fix step 01")).toBeInTheDocument();
    expect(
      screen.getByText("Fix the error in Step 01 to build your code."),
    ).toBeInTheDocument();
    expect(screen.getByText("Network name (SSID) is required")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save png/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeDisabled();
    expect(screen.getByTitle("Copy PNG picture to clipboard")).toBeDisabled();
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

  it("exposes dialog trigger ARIA attributes and restores focus to Print it (QR code) on Escape, Close, backdrop click, and afterprint", async () => {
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

    const printBtn = screen.getByRole("button", { name: "Print it (QR code)" });
    expect(printBtn).toHaveAttribute("aria-haspopup", "dialog");
    expect(printBtn).toHaveAttribute("aria-expanded", "false");

    // Open and close via Escape
    await user.click(printBtn);
    const openDialog = screen.getByRole("dialog");
    expect(openDialog).toBeInTheDocument();
    expect(printBtn).toHaveAttribute("aria-expanded", "true");
    expect(printBtn).toHaveAttribute("aria-controls", openDialog.id);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(printBtn).toHaveAttribute("aria-expanded", "false");
    expect(printBtn).toHaveFocus();

    // Reopen and close via Close button
    await user.click(printBtn);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(printBtn).toHaveFocus();

    // Reopen and close via backdrop click
    await user.click(printBtn);
    const dialog = screen.getByRole("dialog");
    await user.click(dialog);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(printBtn).toHaveFocus());

    // Reopen and close via afterprint event
    await user.click(printBtn);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent(window, new Event("afterprint"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(printBtn).toHaveFocus());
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
    fireEvent.click(screen.getByText("Scan checks").closest("button")!);
    expect(screen.getByText(/48% of weakest correction block/i)).toBeInTheDocument();
  });

  it("evaluates transparent background contrast against active substrate and shows Save PDF, CMYK, and N-Up in Print Pro mode", () => {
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
    fireEvent.click(screen.getByText("Scan checks").closest("button")!);
    expect(screen.getAllByText(/See-through background/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Save PDF/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Print specs:/i }));
    expect(screen.getByText(/Crop marks/i)).toBeInTheDocument();
    expect(screen.getByText(/K-Only CMYK/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /N-up gang sheet/i })).toBeInTheDocument();
    expect(screen.getByText(/ISO\/IEC 15415:2024/i)).toBeInTheDocument();
  });

  it("renders light-paper transparency safety mat in preview viewport and loupe lens when transparentBg is enabled on white substrate", async () => {
    const user = userEvent.setup();
    render(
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

    const viewport = screen.getByTestId("qr-stage");
    expect(viewport).toHaveClass("bg-checkerboard-light");
    expect(screen.getByText(/see-through · light mat/i)).toBeInTheDocument();
    expect(screen.getByTestId("transparent-bg-warning")).toBeInTheDocument();

    // Opening the loupe lens also applies the light transparency mat
    await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
    const lens = screen.getByTestId("qr-loupe-lens");
    expect(lens).toHaveClass("bg-checkerboard-light");

    // Switching to dark-shirt preview flips both stage and lens to dark checkerboard
    await user.click(screen.getByRole("button", { name: /Preview dark shirt/i }));
    expect(viewport).toHaveClass("bg-checkerboard-dark");
    expect(lens).toHaveClass("bg-checkerboard-dark");

    // Switching to Kraft substrate switches away from checkerboard to kraft texture
    await user.click(screen.getByRole("button", { name: "Kraft" }));
    expect(viewport).not.toHaveClass("bg-checkerboard-light");
    expect(viewport).not.toHaveClass("bg-checkerboard-dark");
    expect(viewport).toHaveClass("sub-kraft");
    expect(lens).not.toHaveClass("bg-checkerboard-light");
  });

  it("copies raw SVG markup to clipboard and shows a confirmation toast when clicking Copy SVG", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText, write: vi.fn() },
    });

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

    const copySvgBtn = screen.getByRole("button", { name: "Copy SVG to clipboard" });
    fireEvent.click(copySvgBtn);

    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedSvg = writeText.mock.calls[0][0] as string;
    expect(copiedSvg.startsWith("<svg")).toBe(true);
    expect(copiedSvg).toContain("</svg>");
    expect(await screen.findByText("SVG copied to clipboard")).toBeInTheDocument();
  });

  it("supports custom 45 mm input in Print Pro mode and downloads 45 mm PDF and EPS files", async () => {
    const blobs: Blob[] = [];
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
      blobs.push(b as Blob);
      return `blob:test-${blobs.length}`;
    });
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    let currentStyle = { ...DEFAULT_STYLE };
    const setStyle = vi.fn((fn: (s: typeof DEFAULT_STYLE) => typeof DEFAULT_STYLE) => {
      currentStyle = fn(currentStyle);
    });

    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={currentStyle}
          setStyle={setStyle}
          filenameBase="hangtag"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Print specs:/i }));
    const mmInput = screen.getByLabelText("Custom print width in millimeters") as HTMLInputElement;
    fireEvent.change(mmInput, { target: { value: "45" } });
    expect(currentStyle.pdfWidthMm).toBe(45);

    rerender(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={currentStyle}
          setStyle={setStyle}
          filenameBase="hangtag"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Save PDF/i }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: /Save EPS/i }));
    await waitFor(() => expect(blobs).toHaveLength(2));

    expect(blobs[0].type).toBe("application/pdf");
    expect(blobs[1].type).toBe("application/postscript");
    expect(await screen.findByText(/Vector EPS saved at 45 mm/i)).toBeInTheDocument();

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });

  it("scopes sticky positioning to lg+ and structures card with scrollable body and pinned export dock", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={DEFAULT_STYLE}
          setStyle={vi.fn()}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    const previewCard = document.getElementById("preview");
    expect(previewCard).not.toBeNull();
    expect(previewCard).toHaveClass("flex", "flex-col");

    const wrapper = previewCard!.parentElement!;
    expect(wrapper).toHaveClass("lg:sticky", "lg:top-[76px]");
    expect(wrapper).not.toHaveClass("sticky");

    const scrollBody = screen.getByTestId("preview-scroll-body");
    expect(scrollBody).toBeInTheDocument();

    const exportDock = screen.getByTestId("preview-export-dock");
    expect(exportDock).toHaveClass("shrink-0");
    expect(exportDock).toContainElement(screen.getByRole("button", { name: /Save PNG/i }));
    expect(exportDock).toContainElement(screen.getByRole("button", { name: /Save SVG/i }));
    expect(exportDock).toContainElement(screen.getByRole("button", { name: /Save PDF/i }));
    expect(exportDock).toContainElement(screen.getByRole("button", { name: /Save EPS/i }));
  });

  it("clamps custom print width to [20, 300] mm on blur and Enter in Print Pro mode", () => {
    let currentStyle = { ...DEFAULT_STYLE };
    const setStyle = vi.fn((fn: (s: typeof DEFAULT_STYLE) => typeof DEFAULT_STYLE) => {
      currentStyle = fn(currentStyle);
    });

    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
          matrix={matrix}
          style={currentStyle}
          setStyle={setStyle}
          filenameBase="hangtag"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
          proMode
        />
      </ToastProvider>,
    );

    const syncRender = () =>
      rerender(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={currentStyle}
            setStyle={setStyle}
            filenameBase="hangtag"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
            proMode
          />
        </ToastProvider>,
      );

    fireEvent.click(screen.getByRole("button", { name: /Print specs:/i }));
    const mmInput = screen.getByLabelText("Custom print width in millimeters") as HTMLInputElement;

    // Lower bound on blur
    fireEvent.change(mmInput, { target: { value: "5" } });
    expect(currentStyle.pdfWidthMm).toBe(50);
    fireEvent.blur(mmInput);
    expect(currentStyle.pdfWidthMm).toBe(20);
    expect(mmInput.value).toBe("20");
    syncRender();

    // Upper bound on blur
    fireEvent.change(mmInput, { target: { value: "999" } });
    expect(currentStyle.pdfWidthMm).toBe(300);
    fireEvent.blur(mmInput);
    expect(currentStyle.pdfWidthMm).toBe(300);
    expect(mmInput.value).toBe("300");
    syncRender();

    // Lower bound on Enter
    fireEvent.change(mmInput, { target: { value: "10" } });
    expect(currentStyle.pdfWidthMm).toBe(300);
    fireEvent.keyDown(mmInput, { key: "Enter" });
    expect(currentStyle.pdfWidthMm).toBe(20);
    expect(mmInput.value).toBe("20");
    syncRender();

    // Upper bound on Enter
    fireEvent.change(mmInput, { target: { value: "500" } });
    expect(currentStyle.pdfWidthMm).toBe(300);
    fireEvent.keyDown(mmInput, { key: "Enter" });
    expect(currentStyle.pdfWidthMm).toBe(300);
    expect(mmInput.value).toBe("300");
  });

  it("portals the loupe lens to document.body with fixed viewport clamping while keeping .scan-sweep overflow-hidden", async () => {
    const user = userEvent.setup();
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 568 });
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    try {
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
          />
        </ToastProvider>,
      );

      const stage = screen.getByTestId("qr-stage");
      expect(stage).toHaveClass("overflow-hidden");

      const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
      vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
        left: 110,
        top: 380,
        right: 306,
        bottom: 576,
        width: 196,
        height: 196,
        x: 110,
        y: 380,
        toJSON: () => ({}),
      });

      await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
      const lens = screen.getByTestId("qr-loupe-lens");

      // Portaled directly to document.body, outside .scan-sweep
      expect(lens.parentElement).toBe(document.body);
      expect(stage.contains(lens)).toBe(false);
      expect(lens).toHaveClass("fixed", "left-0", "top-0");

      // Initial toggle centers on QR (anchor = 208, 478 -> top-left = 142, 412)
      expect(lens.style.transform).toBe("translate3d(142px, 412px, 0px)");
      expect(lens.style.background).not.toBe("");

      // Pointer near bottom-right corner clamps to [8, 320 - 132 - 8 = 180] and [8, 568 - 132 - 8 = 428]
      fireEvent.pointerDown(qrImg, { clientX: 300, clientY: 560, pointerType: "mouse" });
      expect(lens.style.transform).toBe("translate3d(180px, 428px, 0px)");

      // Pointer near top-left clamps to 8px margin when scope is near (0, 0)
      vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
        left: 10,
        top: 10,
        right: 206,
        bottom: 206,
        width: 196,
        height: 196,
        x: 10,
        y: 10,
        toJSON: () => ({}),
      });
      fireEvent.pointerMove(qrImg, { clientX: 20, clientY: 20, pointerType: "pen" });
      expect(lens.style.transform).toBe("translate3d(8px, 8px, 0px)");
    } finally {
      rafSpy.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origW });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origH });
    }
  });

  it("lifts touch loupe by 76px above fingertip, flips below near top viewport margin, and keeps zero offset for mouse/pen", async () => {
    const user = userEvent.setup();
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    try {
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
          />
        </ToastProvider>,
      );

      const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
      vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
        left: 97,
        top: 60,
        right: 293,
        bottom: 256,
        width: 196,
        height: 196,
        x: 97,
        y: 60,
        toJSON: () => ({}),
      });

      await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
      const lens = screen.getByTestId("qr-loupe-lens");

      // Touch in lower part of QR (clientY=220): liftedTop = 220 - 76 - 66 = 78 (>= 8)
      fireEvent.pointerDown(qrImg, { clientX: 195, clientY: 220, pointerType: "touch" });
      expect(lens.style.transform).toBe("translate3d(129px, 78px, 0px)");

      // Touch near top of viewport (clientY=100): liftedTop = 100 - 76 - 66 = -42 (< 8) -> flips below: 100 + 76 - 66 = 110
      fireEvent.pointerMove(qrImg, { clientX: 195, clientY: 100, pointerType: "touch" });
      expect(lens.style.transform).toBe("translate3d(129px, 110px, 0px)");

      // Mouse at same point has zero vertical offset: 100 - 66 = 34
      fireEvent.pointerMove(qrImg, { clientX: 195, clientY: 100, pointerType: "mouse" });
      expect(lens.style.transform).toBe("translate3d(129px, 34px, 0px)");

      // Pen at same point has zero vertical offset: 100 - 66 = 34
      fireEvent.pointerMove(qrImg, { clientX: 195, clientY: 100, pointerType: "pen" });
      expect(lens.style.transform).toBe("translate3d(129px, 34px, 0px)");
    } finally {
      rafSpy.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origW });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origH });
    }
  });

  it("recalculates fixed loupe position on scroll/resize and hides when QR scope scrolls out of viewport", async () => {
    const user = userEvent.setup();
    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    try {
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
          />
        </ToastProvider>,
      );

      const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
      let currentRect = {
        left: 800,
        top: 200,
        right: 996,
        bottom: 396,
        width: 196,
        height: 196,
        x: 800,
        y: 200,
        toJSON: () => ({}),
      };
      vi.spyOn(qrImg, "getBoundingClientRect").mockImplementation(() => currentRect);

      await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
      const lens = screen.getByTestId("qr-loupe-lens");
      // Center of QR: (898, 298) -> top-left: (832, 232)
      expect(lens.style.transform).toBe("translate3d(832px, 232px, 0px)");

      // Scroll shifts scope upward by 100px
      currentRect = { ...currentRect, top: 100, bottom: 296, y: 100 };
      fireEvent.scroll(window);
      expect(screen.getByTestId("qr-loupe-lens").style.transform).toBe("translate3d(832px, 132px, 0px)");

      // Scroll pushes scope completely above viewport -> portal hides
      currentRect = { ...currentRect, top: -250, bottom: -54, y: -250 };
      fireEvent.scroll(window);
      expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();

      // Scroll brings scope back into viewport -> portal reappears
      currentRect = { ...currentRect, top: 150, bottom: 346, y: 150 };
      fireEvent.scroll(window);
      expect(screen.getByTestId("qr-loupe-lens").style.transform).toBe("translate3d(832px, 182px, 0px)");
    } finally {
      rafSpy.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: origW });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: origH });
    }
  });

  it("subscribes to (pointer: fine) media query changes and updates hover hint and mouse hover magnification live", () => {
    const origMatchMedia = window.matchMedia;
    let matches = false;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(pointer: fine)" ? matches : false,
      media: query,
      onchange: null,
      addEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
        if (query === "(pointer: fine)") listeners.add(cb);
      },
      removeEventListener: (_type: string, cb: (e: MediaQueryListEvent) => void) => {
        if (query === "(pointer: fine)") listeners.delete(cb);
      },
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
          />
        </ToastProvider>,
      );

      const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
      vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
        left: 100,
        top: 100,
        right: 296,
        bottom: 296,
        width: 196,
        height: 196,
        x: 100,
        y: 100,
        toJSON: () => ({}),
      });

      // Initially coarse pointer: mouse hover does not open loupe
      fireEvent.pointerMove(qrImg, { clientX: 150, clientY: 150, pointerType: "mouse" });
      expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();

      // Hybrid device connects a fine pointer (mouse/trackpad)
      matches = true;
      act(() => {
        for (const cb of listeners) {
          cb({ matches: true, media: "(pointer: fine)" } as MediaQueryListEvent);
        }
      });

      fireEvent.pointerMove(qrImg, { clientX: 150, clientY: 150, pointerType: "mouse" });
      expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();

      // Leaving hides hover loupe
      fireEvent.pointerLeave(qrImg);
      expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
    } finally {
      rafSpy.mockRestore();
      window.matchMedia = origMatchMedia;
    }
  });

  it("dismisses desktop hover loupe on Escape without moving focus or reopening on pointer jitter", () => {
    const origMatchMedia = window.matchMedia;
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(pointer: fine)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(
        <ToastProvider>
          <PreviewPanel
            payload="https://stitchcode.run"
            matrix={matrix}
            style={DEFAULT_STYLE}
            filenameBase="stitchcode-test"
            logoGrid={null}
            logoN={0}
            onAutoFix={onAutoFix}
          />
        </ToastProvider>,
      );

      const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });
      const copyBtn = screen.getByRole("button", { name: "Copy PNG to clipboard" });
      copyBtn.focus();
      expect(copyBtn).toHaveFocus();

      vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
        left: 100,
        top: 100,
        right: 296,
        bottom: 296,
        width: 196,
        height: 196,
        x: 100,
        y: 100,
        toJSON: () => ({}),
      });

      // Hover opens the lens
      fireEvent.pointerMove(qrImg, { clientX: 160, clientY: 160, pointerType: "mouse" });
      expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();

      // Escape dismisses hover lens without moving focus
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
      expect(copyBtn).toHaveFocus();

      // Pointer jitter while still over QR does not reopen the lens
      fireEvent.pointerMove(qrImg, { clientX: 162, clientY: 161, pointerType: "mouse" });
      expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();

      // Leaving and re-entering re-enables hover magnification
      fireEvent.pointerLeave(qrImg);
      fireEvent.pointerMove(qrImg, { clientX: 170, clientY: 170, pointerType: "mouse" });
      expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();
    } finally {
      rafSpy.mockRestore();
      window.matchMedia = origMatchMedia;
    }
  });

  it("supports keyboard panning with arrows, Shift+arrows, clamping, Home recentering, and Escape focus restore", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://stitchcode.run"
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
    const qrImg = screen.getByRole("img", { name: /Live QR code preview/i });

    // Not focusable when loupe is off
    expect(qrImg).not.toHaveAttribute("tabindex");
    expect(qrImg).not.toHaveAttribute("aria-keyshortcuts");
    expect(qrImg).not.toHaveAttribute("aria-describedby");

    vi.spyOn(qrImg, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 100,
      right: 296,
      bottom: 296,
      width: 196,
      height: 196,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });

    await user.click(magnifyBtn);

    // Focusable with ARIA metadata and updated hint when loupe is on
    expect(qrImg).toHaveAttribute("tabindex", "0");
    expect(qrImg).toHaveAttribute(
      "aria-keyshortcuts",
      "ArrowUp ArrowDown ArrowLeft ArrowRight Home Escape",
    );
    const hint = screen.getByText("arrows, tap, or drag · Esc to close");
    expect(hint).toHaveAttribute("id");
    expect(qrImg).toHaveAttribute("aria-describedby", hint.getAttribute("id"));

    const getInnerCoords = () => {
      const lens = screen.getByTestId("qr-loupe-lens");
      const inner = lens.querySelector(".qr-live") as HTMLElement;
      const match = inner.style.transform.match(/translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/);
      expect(match).not.toBeNull();
      return { tx: Number(match![1]), ty: Number(match![2]) };
    };

    // Centered at (98, 98): LOUPE_RADIUS(66) - 98 * 3.2 = -247.6
    const center = getInnerCoords();
    expect(center.tx).toBeCloseTo(66 - 98 * 3.2, 4);
    expect(center.ty).toBeCloseTo(66 - 98 * 3.2, 4);

    qrImg.focus();
    expect(qrImg).toHaveFocus();

    // ArrowRight moves +12px on x (98 -> 110) and calls preventDefault
    const rightEvent = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    act(() => {
      qrImg.dispatchEvent(rightEvent);
    });
    expect(rightEvent.defaultPrevented).toBe(true);
    expect(getInnerCoords().tx).toBeCloseTo(66 - 110 * 3.2, 4);
    expect(getInnerCoords().ty).toBeCloseTo(66 - 98 * 3.2, 4);

    // Shift+ArrowDown moves +24px on y (98 -> 122)
    fireEvent.keyDown(qrImg, { key: "ArrowDown", shiftKey: true });
    expect(getInnerCoords().tx).toBeCloseTo(66 - 110 * 3.2, 4);
    expect(getInnerCoords().ty).toBeCloseTo(66 - 122 * 3.2, 4);

    // Repeated Shift+ArrowLeft clamps at x = 0
    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(qrImg, { key: "ArrowLeft", shiftKey: true });
    }
    expect(getInnerCoords().tx).toBeCloseTo(66, 4);
    expect(getInnerCoords().ty).toBeCloseTo(66 - 122 * 3.2, 4);

    // Repeated Shift+ArrowUp clamps at y = 0
    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(qrImg, { key: "ArrowUp", shiftKey: true });
    }
    expect(getInnerCoords().tx).toBeCloseTo(66, 4);
    expect(getInnerCoords().ty).toBeCloseTo(66, 4);

    // Repeated Shift+ArrowRight & Shift+ArrowDown clamp at (w=196, h=196)
    for (let i = 0; i < 12; i++) {
      fireEvent.keyDown(qrImg, { key: "ArrowRight", shiftKey: true });
      fireEvent.keyDown(qrImg, { key: "ArrowDown", shiftKey: true });
    }
    expect(getInnerCoords().tx).toBeCloseTo(66 - 196 * 3.2, 4);
    expect(getInnerCoords().ty).toBeCloseTo(66 - 196 * 3.2, 4);

    // Home recenters to (98, 98)
    fireEvent.keyDown(qrImg, { key: "Home" });
    expect(getInnerCoords().tx).toBeCloseTo(center.tx, 4);
    expect(getInnerCoords().ty).toBeCloseTo(center.ty, 4);

    // Pre-prevented Escape (e.g. from an open dialog or Tip popover) does not close the loupe
    const preventedEsc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    preventedEsc.preventDefault();
    act(() => {
      window.dispatchEvent(preventedEsc);
    });
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("qr-loupe-lens")).toBeInTheDocument();

    // Unhandled Escape closes toggled loupe and restores focus to Magnify because scopeRef held focus
    fireEvent.keyDown(window, { key: "Escape" });
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
    expect(magnifyBtn).toHaveFocus();
    expect(qrImg).not.toHaveAttribute("tabindex");

    // When another element holds focus, Escape closes toggled loupe without stealing focus
    await user.click(magnifyBtn);
    const copyBtn = screen.getByRole("button", { name: "Copy PNG to clipboard" });
    copyBtn.focus();
    expect(copyBtn).toHaveFocus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(magnifyBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
    expect(copyBtn).toHaveFocus();
  });

  it("renders destination box with Example badge, Open/Copy Link, Print Ruler, and WCAG 2.5.3 Proof label", () => {
    const matrix = createMatrix("https://github.com/RUN-APPAREL/stitchcode", "M");
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://github.com/RUN-APPAREL/stitchcode"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="stitchcode-example"
          logoGrid={null}
          logoN={0}
          onAutoFix={vi.fn()}
        />
      </ToastProvider>,
    );

    expect(screen.getByText(/Example · Edit in Step 01/i)).toBeInTheDocument();
    expect(screen.getByText("github.com/RUN-APPAREL/stitchcode")).toHaveAttribute(
      "title",
      "https://github.com/RUN-APPAREL/stitchcode",
    );
    expect(screen.getByRole("link", { name: /Open Link/i })).toHaveAttribute(
      "href",
      "https://github.com/RUN-APPAREL/stitchcode",
    );
    expect(screen.getByRole("button", { name: /Copy Link/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Print it \(QR code\)/i })).toBeInTheDocument();
    const ruler = screen.getByTestId("print-ruler-bar");
    expect(ruler).toHaveTextContent(/Card/i);
    expect(ruler).toHaveTextContent(/2\.5 cm/i);
    expect(ruler).toHaveTextContent(/Hangtag/i);
    expect(ruler).toHaveTextContent(/3\.5 cm/i);
    expect(ruler).toHaveTextContent(/Poster/i);
    expect(ruler).toHaveTextContent(/8\.0 cm/i);
  });

  it("supports >100 batch rows in the switcher and shows WCAG 2.5.3 Proof label in Print Pro mode", () => {
    const matrix = createMatrix("https://example.com/tag/SKU-150", "M");
    const { rerender } = render(
      <ToastProvider>
        <PreviewPanel
          payload="https://example.com/tag/SKU-150"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="SKU-150"
          logoGrid={null}
          logoN={0}
          onAutoFix={vi.fn()}
          proMode
          batchContext={{
            hasRows: true,
            rowIndex: 149,
            totalRows: 250,
            filename: "SKU-150",
            captionOverride: "",
            onSelectRow: vi.fn(),
          }}
        />
      </ToastProvider>,
    );

    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 150 of 250 · SKU-150");
    const rowSelect = screen.getByRole("combobox", { name: /Jump to batch row/i });
    expect(rowSelect.querySelectorAll("option")).toHaveLength(250);

    // Non-batch Print Pro mode shows WCAG 2.5.3 matching Proof button
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload="https://example.com/tag/SKU-150"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="SKU-150"
          logoGrid={null}
          logoN={0}
          onAutoFix={vi.fn()}
          proMode
        />
      </ToastProvider>,
    );
    expect(screen.getByRole("button", { name: /Proof sheet \(print QR code\)/i })).toBeInTheDocument();
  });

  it("renders malformed percent-encoded mailto: payloads without throwing URIError", () => {
    const matrix = createMatrix("mailto:100%", "M");
    render(
      <ToastProvider>
        <PreviewPanel
          payload="mailto:100%"
          matrix={matrix}
          style={DEFAULT_STYLE}
          filenameBase="mailto-edge"
          logoGrid={null}
          logoN={0}
          onAutoFix={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(screen.getByText("100%")).toBeInTheDocument();
  });
});
