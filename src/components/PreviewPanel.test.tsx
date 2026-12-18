import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
    // No frame contrast check when frameStyle is "none"
    expect(screen.queryByText("Frame label contrast")).not.toBeInTheDocument();
  });

  it("shows passing caption contrast check and non-square dimensions when framed", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{
            ...DEFAULT_STYLE,
            frameStyle: "bottom-bar",
            frameText: "Scan for menu",
            frameColor: "#1c1c1a",
            frameTextColor: "#ffffff",
          }}
          filenameBase="stitchcode-framed"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("Frame label contrast")).toBeInTheDocument();
    expect(screen.getByText(/Label text stands out clearly/i)).toBeInTheDocument();
    // Non-square export dimension readout (1024 × H px)
    expect(screen.getByText(/1024 × \d+ px/)).toBeInTheDocument();
  });

  it("flags low-contrast caption and frame colour pairs below 4.5:1", () => {
    render(
      <ToastProvider>
        <PreviewPanel
          payload="https://RUN-APPAREL.github.io/stitchcode"
          matrix={matrix}
          style={{
            ...DEFAULT_STYLE,
            frameStyle: "badge",
            frameText: "Scan me",
            frameColor: "#999999",
            frameTextColor: "#888888",
          }}
          filenameBase="stitchcode-low-contrast"
          logoGrid={null}
          logoN={0}
          onAutoFix={onAutoFix}
        />
      </ToastProvider>,
    );

    expect(screen.getByText("Frame label contrast")).toBeInTheDocument();
    expect(screen.getByText(/needs at least 4\.5:1/i)).toBeInTheDocument();
  });
});
