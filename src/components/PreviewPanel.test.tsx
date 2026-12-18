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
  });

  it("shows Needs input badge, error checklist, and disables export buttons when validationErrors exist", () => {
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

    expect(screen.getByText("Needs input")).toBeInTheDocument();
    expect(screen.queryByText(/ready to scan/i)).not.toBeInTheDocument();
    expect(screen.getByText("Network name (SSID) is required")).toBeInTheDocument();
    expect(screen.getByText("Password required for WPA / WEP")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save SVG/i })).toBeDisabled();
    expect(screen.getByTitle("Copy to clipboard")).toBeDisabled();
    expect(screen.getByTitle("Open a ready-to-print sheet")).toBeDisabled();
  });
});
