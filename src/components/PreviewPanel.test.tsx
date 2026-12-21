import { Profiler } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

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
    expect(screen.getByRole("button", { name: "Copy PNG to clipboard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print it (QR code)" })).toBeInTheDocument();

    // Live QR container has role="img" with descriptive aria-label
    const qrImg = screen.getByRole("img", { name: /Live QR code preview on white paper/i });
    expect(qrImg).toBeInTheDocument();

    // Scan checks container exposes aria-live="polite"
    const scanChecksHeading = screen.getByText("Scan checks");
    expect(scanChecksHeading.closest("[aria-live='polite']")).not.toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: /Save EPS/i }));

    expect(blobs).toHaveLength(2);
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
    expect(wrapper).toHaveClass("lg:sticky", "lg:top-[92px]");
    expect(wrapper).not.toHaveClass("sticky");

    const scrollBody = screen.getByTestId("preview-scroll-body");
    expect(scrollBody).toHaveClass("flex-1", "min-h-0", "overflow-y-auto", "overscroll-contain");

    const exportDock = screen.getByTestId("preview-export-dock");
    expect(exportDock).toHaveClass("shrink-0");
    expect(exportDock).toContainElement(screen.getByRole("button", { name: /Save image/i }));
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

  it("attaches no scroll/resize listener and sets no --preview-fit-h on < 1024px viewports", () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    const addSpy = vi.spyOn(window, "addEventListener");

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

    const scrollOrResizeCalls = addSpy.mock.calls.filter(
      ([type]) => type === "scroll" || type === "resize",
    );
    expect(scrollOrResizeCalls).toHaveLength(0);

    const wrapper = document.getElementById("preview")!.parentElement!;
    expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("");

    window.dispatchEvent(new Event("scroll"));
    expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("");
  });

  it("updates --preview-fit-h via ref on >= 1024px with zero React renders and cleans up across breakpoint and proMode changes", () => {
    let isDesktop = true;
    const mqlListeners = new Set<(e: MediaQueryListEvent) => void>();
    window.matchMedia = vi.fn((query: string) => ({
      get matches() {
        return query === "(min-width: 1024px)" ? isDesktop : false;
      },
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        if (query === "(min-width: 1024px)" && typeof cb === "function") {
          mqlListeners.add(cb as (e: MediaQueryListEvent) => void);
        }
      },
      removeEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        if (query === "(min-width: 1024px)" && typeof cb === "function") {
          mqlListeners.delete(cb as (e: MediaQueryListEvent) => void);
        }
      },
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id: number) => {
        rafCallbacks.delete(id);
      });
    const flushRaf = () => {
      const pending = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of pending) cb(performance.now());
    };

    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const origInnerHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });

    let currentTop = 200;
    const onRender = vi.fn();

    try {
      const { rerender, unmount } = render(
        <Profiler id="preview-scroll" onRender={onRender}>
          <ToastProvider>
            <PreviewPanel
              payload="https://stitchcode.run"
              matrix={matrix}
              style={DEFAULT_STYLE}
              filenameBase="stitchcode-test"
              logoGrid={null}
              logoN={0}
              onAutoFix={onAutoFix}
              proMode={false}
            />
          </ToastProvider>
        </Profiler>,
      );

      const wrapper = document.getElementById("preview")!.parentElement!;
      vi.spyOn(wrapper, "getBoundingClientRect").mockImplementation(
        () =>
          ({
            top: currentTop,
            bottom: currentTop + 500,
            left: 0,
            right: 400,
            width: 400,
            height: 500,
            x: 0,
            y: currentTop,
            toJSON: () => {},
          }) as DOMRect,
      );

      // Initial rAF sets --preview-fit-h = 900 - 200 - 16 = 684px
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("684px");

      onRender.mockClear();

      // Scroll while top > 93 updates --preview-fit-h without triggering React renders
      currentTop = 150;
      window.dispatchEvent(new Event("scroll"));
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("734px");
      expect(onRender).toHaveBeenCalledTimes(0);

      // Scroll until sticky engages (top <= 93) clears --preview-fit-h with zero React renders
      currentTop = 92;
      window.dispatchEvent(new Event("scroll"));
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("");
      expect(onRender).toHaveBeenCalledTimes(0);

      // Scroll back above sticky threshold restores --preview-fit-h
      currentTop = 200;
      window.dispatchEvent(new Event("scroll"));
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("684px");
      expect(onRender).toHaveBeenCalledTimes(0);

      // Crossing below 1024px detaches listeners, cancels pending rAF, and removes --preview-fit-h
      currentTop = 250;
      window.dispatchEvent(new Event("scroll")); // queues pending rAF
      expect(rafCallbacks.size).toBeGreaterThan(0);

      isDesktop = false;
      for (const cb of mqlListeners) cb({ matches: false } as MediaQueryListEvent);

      expect(cancelRafSpy).toHaveBeenCalled();
      expect(rafCallbacks.size).toBe(0);
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("");
      expect(onRender).toHaveBeenCalledTimes(0);

      // Scroll while < 1024px does nothing
      window.dispatchEvent(new Event("scroll"));
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("");

      // Crossing back >= 1024px re-attaches listeners and immediately computes --preview-fit-h
      isDesktop = true;
      for (const cb of mqlListeners) cb({ matches: true } as MediaQueryListEvent);
      flushRaf();
      expect(wrapper.style.getPropertyValue("--preview-fit-h")).toBe("634px");
      expect(onRender).toHaveBeenCalledTimes(0);

      // Toggling proMode cleans up and re-subscribes without leaking listeners
      rerender(
        <Profiler id="preview-scroll" onRender={onRender}>
          <ToastProvider>
            <PreviewPanel
              payload="https://stitchcode.run"
              matrix={matrix}
              style={DEFAULT_STYLE}
              filenameBase="stitchcode-test"
              logoGrid={null}
              logoN={0}
              onAutoFix={onAutoFix}
              proMode={true}
            />
          </ToastProvider>
        </Profiler>,
      );
      expect(mqlListeners.size).toBe(1);

      unmount();
      expect(mqlListeners.size).toBe(0);
      const scrollAdded = addSpy.mock.calls.filter(([type]) => type === "scroll").length;
      const scrollRemoved = removeSpy.mock.calls.filter(([type]) => type === "scroll").length;
      expect(scrollRemoved).toBe(scrollAdded);
    } finally {
      if (origInnerHeight) Object.defineProperty(window, "innerHeight", origInnerHeight);
    }
  });

  it("renders cleanly when window.matchMedia is unavailable", () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia;

    expect(() =>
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
      ),
    ).not.toThrow();
  });
});
