import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { StylePanel } from "./StylePanel";
import { DEFAULT_STYLE, type StyleState } from "../lib/style";
import { ToastProvider } from "./ui";

describe("StylePanel component", () => {
  const setStyle = vi.fn();

  const renderPanel = (
    style: StyleState,
    mergePct: number | null = null,
    logoWarning: string | null = null,
  ) => (
    <ToastProvider>
      <StylePanel
        style={style}
        setStyle={setStyle}
        mergePct={mergePct}
        logoWarning={logoWarning}
      />
    </ToastProvider>
  );

  it("keeps a polite ARIA status container mounted for the quiet-zone margin warning", () => {
    const { container, rerender } = render(renderPanel({ ...DEFAULT_STYLE, margin: 4 }));
    const styleCard = container.querySelector<HTMLElement>("#style")!;

    const initialStatuses = within(styleCard).getAllByRole("status");
    expect(initialStatuses).toHaveLength(3);
    for (const el of initialStatuses) {
      expect(el).toHaveAttribute("aria-live", "polite");
      expect(el).toHaveAttribute("aria-atomic", "true");
    }

    const marginRegion = initialStatuses[0];
    expect(marginRegion).toBeEmptyDOMElement();

    rerender(renderPanel({ ...DEFAULT_STYLE, margin: 2 }));

    const warning = screen.getByText(/Too thin — scanners need at least 4 squares/);
    expect(marginRegion).toContainElement(warning);

    // Dragging within the warning range keeps the same status container and warning text
    rerender(renderPanel({ ...DEFAULT_STYLE, margin: 1 }));
    expect(marginRegion).toContainElement(
      screen.getByText(/Too thin — scanners need at least 4 squares/),
    );

    rerender(renderPanel({ ...DEFAULT_STYLE, margin: 4 }));
    expect(marginRegion).toBeEmptyDOMElement();
  });

  it("updates logo safety status inside a persistently mounted polite ARIA status region", () => {
    const withStitchLogo: StyleState = {
      ...DEFAULT_STYLE,
      logo: "data:image/png;base64,abc",
      logoMode: "stitch",
      ec: "H",
    };
    const { rerender } = render(renderPanel(withStitchLogo, 10));

    const stitchMsg = screen.getByText(
      /Safe at any size — the whole code sits on top of your picture/,
    );
    const logoStatusRegion = stitchMsg.closest('[role="status"]');
    expect(logoStatusRegion).not.toBeNull();
    expect(logoStatusRegion).toHaveAttribute("aria-live", "polite");
    expect(logoStatusRegion).toHaveAttribute("aria-atomic", "true");

    // Switch to inlay mode (safe coverage <= 20%)
    const withInlayLogo: StyleState = { ...withStitchLogo, logoMode: "inlay" };
    rerender(renderPanel(withInlayLogo, 15));
    expect(logoStatusRegion).toContainElement(screen.getByText(/Still easy to scan/));

    // Warning threshold (> 20% and <= 25%)
    rerender(renderPanel(withInlayLogo, 22));
    expect(logoStatusRegion).toContainElement(
      screen.getByText(/Getting busy — try more Fade or a smaller picture/),
    );

    // Danger threshold (> 25%)
    rerender(renderPanel(withInlayLogo, 30));
    expect(logoStatusRegion).toContainElement(
      screen.getByText(/Too busy to scan — make your picture smaller/),
    );
  });

  it("keeps polite ARIA status containers mounted for inlay EC and logo warnings", () => {
    const { container, rerender } = render(renderPanel({ ...DEFAULT_STYLE, logo: null }, null, null));
    const styleCard = container.querySelector<HTMLElement>("#style")!;

    const initialStatuses = within(styleCard).getAllByRole("status");
    const ecWarningRegion = initialStatuses[1];
    const logoWarningRegion = initialStatuses[2];
    expect(ecWarningRegion).toHaveAttribute("aria-live", "polite");
    expect(ecWarningRegion).toHaveAttribute("aria-atomic", "true");
    expect(ecWarningRegion).toBeEmptyDOMElement();
    expect(logoWarningRegion).toHaveAttribute("aria-live", "polite");
    expect(logoWarningRegion).toHaveAttribute("aria-atomic", "true");
    expect(logoWarningRegion).toBeEmptyDOMElement();

    rerender(
      renderPanel(
        {
          ...DEFAULT_STYLE,
          logo: "data:image/png;base64,abc",
          logoMode: "inlay",
          ec: "M",
        },
        15,
        "Your picture looks completely blank at this setting.",
      ),
    );

    expect(ecWarningRegion).toContainElement(
      screen.getByText(/"Into the code" needs the Safety level set to H — or use "Behind the code"\./),
    );
    expect(logoWarningRegion).toContainElement(
      screen.getByText("Your picture looks completely blank at this setting."),
    );
  });
});
