import { Profiler } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DOMPurify from "dompurify";
import { PreviewPanel } from "./PreviewPanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { createMatrix } from "../lib/qr";
import { ToastProvider } from "./ui";

function mockFinePointer(matches: boolean) {
  return vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: query === "(pointer: fine)" ? matches : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

function makeMockRect(left: number, top: number, width = 300, height = 300): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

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

  it("keeps hover loupe ref-driven across 10 pointermoves in 5 frames with 0 PreviewPanel re-renders, 0 closed PrintSheet sanitizations, 1 rect read, and 1 inline SVG", () => {
    mockFinePointer(true);

    // Dense stitch-mode QR (V6 at EC H)
    const stitchPayload =
      "https://RUN-APPAREL.github.io/stitchcode/?mode=stitch&proof=loupe-perf-regression";
    const stitchMatrix = createMatrix(stitchPayload, "H");
    const logoN = 20;
    const logoRes = 3;
    const gridSide = logoN * logoRes;
    const logoGrid = new Uint8Array(gridSide * gridSide);
    for (let i = 0; i < logoGrid.length; i++) {
      logoGrid[i] = i % 2;
    }
    const stitchStyle: StyleState = {
      ...DEFAULT_STYLE,
      ec: "H",
      logo: "data:image/png;base64,iVBORw0KGgo=",
      logoMode: "stitch",
      logoScale: 0.65,
    };

    let urlCounter = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    const createUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => {
        const u = `blob:http://localhost/loupe-${++urlCounter}`;
        createdUrls.push(u);
        return u;
      });
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation((url: string) => {
        revokedUrls.push(url);
      });

    const sanitizeSpy = vi.spyOn(DOMPurify, "sanitize");

    let rafId = 0;
    const rafQueue = new Map<number, FrameRequestCallback>();
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = ++rafId;
        rafQueue.set(id, cb);
        return id;
      });
    const cancelRafSpy = vi
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation((id: number) => {
        rafQueue.delete(id);
      });

    const flushFrame = () => {
      const pending = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of pending) {
        cb(performance.now());
      }
    };

    const commits: string[] = [];
    const onRender = (_id: string, phase: "mount" | "update" | "nested-update") => {
      commits.push(phase);
    };

    const { container, unmount } = render(
      <ToastProvider>
        <Profiler id="preview-panel" onRender={onRender}>
          <PreviewPanel
            payload={stitchPayload}
            matrix={stitchMatrix}
            style={stitchStyle}
            filenameBase="stitchcode-bench"
            logoGrid={logoGrid}
            logoN={logoN}
            onAutoFix={onAutoFix}
          />
        </Profiler>
      </ToastProvider>,
    );

    // Only 1 initial sanitize (for live preview); closed PrintSheet did not sanitize
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);

    // Only 1 inline <svg> exists in the DOM (no duplicate inline SVG for the loupe)
    expect(container.querySelectorAll("svg.qr-live, .qr-live svg")).toHaveLength(1);

    const loupe = screen.getByTestId("qr-loupe-lens");
    const loupeImg = loupe.querySelector("img");
    expect(loupeImg).not.toBeNull();
    expect(loupeImg?.getAttribute("src")).toBe(createdUrls[0]);
    expect(loupeImg?.draggable).toBe(false);
    expect(loupe.style.opacity).toBe("0");

    const hint = screen.getByText("hover to magnify");
    expect(hint).toBeInTheDocument();

    const scopeEl = container.querySelector(".qr-live") as HTMLDivElement;
    expect(scopeEl).not.toBeNull();
    const rectSpy = vi
      .spyOn(scopeEl, "getBoundingClientRect")
      .mockReturnValue(makeMockRect(20, 40, 300, 300));

    // Record baseline before hover interaction
    const commitsBeforeHover = commits.length;
    sanitizeSpy.mockClear();

    // Enter + 10 pointermove events across 5 animation frames
    act(() => {
      fireEvent.pointerEnter(scopeEl, { clientX: 50, clientY: 80 });
    });

    for (let frame = 0; frame < 5; frame++) {
      act(() => {
        const x1 = 60 + frame * 30;
        const y1 = 90 + frame * 20;
        const x2 = x1 + 15;
        const y2 = y1 + 10;
        fireEvent.pointerMove(scopeEl, { clientX: x1, clientY: y1 });
        fireEvent.pointerMove(scopeEl, { clientX: x2, clientY: y2 });
        flushFrame();
      });
    }

    // 0 PreviewPanel re-renders during hover
    expect(commits.length - commitsBeforeHover).toBe(0);
    // 0 closed PrintSheet DOMPurify.sanitize calls during hover
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);
    // Exactly 1 initial getBoundingClientRect call
    expect(rectSpy).toHaveBeenCalledTimes(1);
    // Still only 1 inline <svg> element
    expect(container.querySelectorAll(".qr-live svg")).toHaveLength(1);

    // Final pointer position: frame=4 -> x2=195, y2=180; relative to rect(20, 40) -> (175, 140)
    expect(loupe.style.opacity).toBe("1");
    expect(loupe.style.transform).toBe("translate3d(109px, 74px, 0)");
    expect(loupe.style.left).toBe("");
    expect(loupe.style.top).toBe("");

    expect(loupeImg?.style.transform).toBe("translate3d(-494px, -382px, 0) scale(1)");
    expect(loupeImg?.style.left).toBe("");
    expect(loupeImg?.style.top).toBe("");
    expect(hint.style.opacity).toBe("0");

    // Scrolling while hovered refreshes cached bounds
    rectSpy.mockReturnValue(makeMockRect(20, 100, 300, 300));
    act(() => {
      window.dispatchEvent(new Event("scroll"));
      flushFrame();
    });
    expect(rectSpy).toHaveBeenCalledTimes(2);
    // With top=100, y = 180 - 100 = 80 -> 80 - 66 = 14px
    expect(loupe.style.transform).toBe("translate3d(109px, 14px, 0)");

    // Leaving hides loupe, restores hint, and cancels any pending animation frame
    act(() => {
      fireEvent.pointerMove(scopeEl, { clientX: 120, clientY: 160 });
      fireEvent.pointerLeave(scopeEl);
    });
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(loupe.style.opacity).toBe("0");
    expect(hint.style.opacity).toBe("1");

    // Unmounting revokes the cached Blob URL
    unmount();
    expect(revokeUrlSpy).toHaveBeenCalledWith(createdUrls[0]);
    expect(rafSpy).toHaveBeenCalled();
  });

  it("skips closed PrintSheet sanitization on substrate switches and sanitizes when PrintSheet opens", () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, "sanitize");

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

    // 1 initial sanitize for the live preview SVG; 0 for closed PrintSheet
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    sanitizeSpy.mockClear();

    // Switching substrates re-renders PreviewPanel but must not sanitize closed PrintSheet
    fireEvent.click(screen.getByText("Kraft"));
    fireEvent.click(screen.getByText("Knit"));
    expect(sanitizeSpy).toHaveBeenCalledTimes(0);

    // Opening PrintSheet runs PrintSheet's memoized SVG render + sanitize once
    fireEvent.click(screen.getByTitle("Open a ready-to-print sheet"));
    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Print this sheet")).toBeInTheDocument();
  });

  it("does not mount loupe or hover hint on coarse-pointer devices", () => {
    mockFinePointer(false);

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

    expect(screen.queryByTestId("qr-loupe-lens")).not.toBeInTheDocument();
    expect(screen.queryByText("hover to magnify")).not.toBeInTheDocument();
  });
});

