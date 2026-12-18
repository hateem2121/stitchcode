import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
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

    // Export buttons
    expect(screen.getByText("Save image")).toBeInTheDocument();
    expect(screen.getByText("Save SVG")).toBeInTheDocument();
  });

  it("mounts polite ARIA status live regions for pass count and decode status and updates them in place", async () => {
    const { rerender } = render(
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

    const passCountEl = screen.getByText("5/6");
    expect(passCountEl).toHaveAttribute("role", "status");
    expect(passCountEl).toHaveAttribute("aria-live", "polite");
    expect(passCountEl).toHaveAttribute("aria-atomic", "true");

    const decodeStatusEl = screen.getByText("Scanning your code…");
    expect(decodeStatusEl).toHaveAttribute("role", "status");
    expect(decodeStatusEl).toHaveAttribute("aria-live", "polite");
    expect(decodeStatusEl).toHaveAttribute("aria-atomic", "true");

    // Changing style updates the pass count inside the same persistently mounted node
    rerender(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{ ...DEFAULT_STYLE, margin: 2 }}
          filenameBase="stitchcode-test"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("4/6")).toBe(passCountEl);

    // Wait for debounced decode test to settle and verify the same status element updates
    await waitFor(
      () => {
        expect(decodeStatusEl).not.toHaveTextContent("Scanning your code…");
      },
      { timeout: 2000 },
    );
    expect(decodeStatusEl).toHaveAttribute("role", "status");
    expect(decodeStatusEl).toHaveAttribute("aria-live", "polite");
    expect(decodeStatusEl).toHaveAttribute("aria-atomic", "true");
  });
});
