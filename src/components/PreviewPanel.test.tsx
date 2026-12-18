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

  it("renders tiered export rows and full unwrapped scan check details", () => {
    const { container } = render(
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

    // Primary and secondary export buttons all have visible labels
    const saveImg = screen.getByRole("button", { name: /Save image/i });
    const saveSvg = screen.getByRole("button", { name: /Save SVG/i });
    const copyBtn = screen.getByRole("button", { name: /Copy/i });
    const printBtn = screen.getByRole("button", { name: /Print it/i });

    expect(saveImg.parentElement).toBe(saveSvg.parentElement);
    expect(copyBtn.parentElement).toBe(printBtn.parentElement);
    expect(saveImg.parentElement).not.toBe(copyBtn.parentElement);

    // Scan check detail paragraphs must not be truncated
    const checkItems = container.querySelectorAll("ul li p");
    expect(checkItems.length).toBeGreaterThan(0);
    for (const p of checkItems) {
      expect(p.className).not.toContain("truncate");
    }
  });
});
