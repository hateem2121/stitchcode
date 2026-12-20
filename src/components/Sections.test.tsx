import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { FAQ, Anatomy } from "./Sections";

const FAQ_ANSWERS = [
  /Everything happens right in your browser/,
  /The SVG export is true vector/,
  /Two ways, and it's never just pasted on top/,
  /Phone cameras are built to read a dark code on a light background/,
  /It's the empty space that shows a scanner exactly where the code begins/,
];

const ANATOMY_DESCRIPTIONS = [
  /Three big squares hiding in the corners/,
  /The dotted line running between the corner squares/,
  /Bigger codes get a small bullseye near the bottom-right corner/,
  /Tiny extra squares tucked beside the corners/,
  /Only on big codes: a small block that announces exactly how many squares/,
  /Every other square is your link or message/,
  /The empty space around the code/,
];

describe("FAQ component", () => {
  it("keeps all 5 FAQ answers mounted in the initial DOM and after toggle clicks", () => {
    render(<FAQ />);

    // All 5 answers must be present in the initial DOM
    for (const pattern of FAQ_ANSWERS) {
      expect(screen.getByText(pattern)).toBeInTheDocument();
    }

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);

    // Every button's aria-controls targets a live role="region" panel
    buttons.forEach((btn, i) => {
      const panelId = btn.getAttribute("aria-controls");
      expect(panelId).toBe(`faq-panel-${i}`);
      const panel = document.getElementById(panelId!);
      expect(panel).toBeInTheDocument();
      expect(panel).toHaveAttribute("role", "region");
      expect(btn).toHaveAttribute("aria-expanded", i === 0 ? "true" : "false");
      expect(panel?.className).toContain(i === 0 ? "grid-rows-[1fr]" : "grid-rows-[0fr]");
    });

    // Click second FAQ item
    fireEvent.click(buttons[1]);
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    expect(buttons[1]).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("faq-panel-0")?.className).toContain("grid-rows-[0fr]");
    expect(document.getElementById("faq-panel-1")?.className).toContain("grid-rows-[1fr]");

    // All 5 answers remain mounted
    for (const pattern of FAQ_ANSWERS) {
      expect(screen.getByText(pattern)).toBeInTheDocument();
    }

    // Click second FAQ item again to close all panels
    fireEvent.click(buttons[1]);
    buttons.forEach((btn) => {
      expect(btn).toHaveAttribute("aria-expanded", "false");
    });

    // All 5 answers still remain mounted when all panels are closed
    for (const pattern of FAQ_ANSWERS) {
      expect(screen.getByText(pattern)).toBeInTheDocument();
    }
  });
});

describe("Anatomy component", () => {
  it("keeps all 7 Anatomy descriptions mounted in the initial DOM and after toggle clicks", () => {
    render(<Anatomy />);

    // All 7 descriptions must be present in the initial DOM
    for (const pattern of ANATOMY_DESCRIPTIONS) {
      expect(screen.getByText(pattern)).toBeInTheDocument();
    }

    const accordionButtons = screen
      .getAllByRole("button")
      .filter((btn) => btn.hasAttribute("aria-controls"));
    expect(accordionButtons).toHaveLength(7);

    // Every item button's aria-controls targets a live role="region" panel
    accordionButtons.forEach((btn, i) => {
      const panelId = btn.getAttribute("aria-controls");
      expect(panelId).toMatch(/^anatomy-panel-/);
      const panel = document.getElementById(panelId!);
      expect(panel).toBeInTheDocument();
      expect(panel).toHaveAttribute("role", "region");
      expect(btn).toHaveAttribute("aria-expanded", i === 0 ? "true" : "false");
      expect(panel?.className).toContain(i === 0 ? "grid-rows-[1fr]" : "grid-rows-[0fr]");
    });

    // Click the last Anatomy item ("Clear border")
    fireEvent.click(accordionButtons[6]);
    expect(accordionButtons[0]).toHaveAttribute("aria-expanded", "false");
    expect(accordionButtons[6]).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById("anatomy-panel-finder")?.className).toContain("grid-rows-[0fr]");
    expect(document.getElementById("anatomy-panel-quiet")?.className).toContain("grid-rows-[1fr]");

    // All 7 descriptions remain mounted after toggling
    for (const pattern of ANATOMY_DESCRIPTIONS) {
      expect(screen.getByText(pattern)).toBeInTheDocument();
    }
  });

  it("applies both qr-live and relative classes to the Anatomy overlay wrapper", () => {
    const { container } = render(<Anatomy />);

    const qrLiveWrappers = container.querySelectorAll(".qr-live");
    expect(qrLiveWrappers).toHaveLength(1);

    const overlayWrapper = qrLiveWrappers[0];
    expect(overlayWrapper).toHaveClass("qr-live", "relative");
    expect(overlayWrapper.querySelector("svg")).toBeInTheDocument();

    const hotspotButtons = overlayWrapper.querySelectorAll("button[aria-label]");
    expect(hotspotButtons).toHaveLength(7);

    // Inner SVG frame should not duplicate qr-live
    const svgFrame = overlayWrapper.firstElementChild;
    expect(svgFrame).not.toHaveClass("qr-live");
  });
});
