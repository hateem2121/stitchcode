import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error("Simulated render crash");
  return <div>Recovered studio view</div>;
}

function RecoveryHarness({ onReset }: { onReset: () => void }) {
  const [shouldThrow, setShouldThrow] = useState(true);
  return (
    <ErrorBoundary
      resetLabel="Reset studio"
      onReset={() => {
        setShouldThrow(false);
        onReset();
      }}
    >
      <Boom shouldThrow={shouldThrow} />
    </ErrorBoundary>
  );
}

describe("App component smoke tests", () => {
  it("renders main header, navigation, and studio section", async () => {
    const { container } = render(<App />);
    // flush the async history load (and its state updates) inside act()
    await act(async () => {});

    // Check title and badges
    expect(screen.getByText("QR code studio")).toBeInTheDocument();
    expect(screen.getByText("no signup")).toBeInTheDocument();
    expect(screen.getByText("works offline")).toBeInTheDocument();

    // Check payload type tabs
    expect(screen.getByText("Link")).toBeInTheDocument();
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.getByText("Wi-Fi")).toBeInTheDocument();
    expect(screen.getByText("Card")).toBeInTheDocument();
    expect(screen.getByText("Email")).toBeInTheDocument();
    expect(screen.getByText("Message")).toBeInTheDocument();
    expect(screen.getByText("Phone")).toBeInTheDocument();

    // Opener specimen wrapper reserves square aspect ratio
    const specimen = container.querySelector(".qr-live.qr-pop");
    expect(specimen).toHaveClass("aspect-square");

    // Skip link & main landmark
    const skipLink = document.querySelector('a[href="#main-content"]');
    expect(skipLink).toHaveTextContent("Skip to main content");
    const main = document.querySelector("main#main-content");
    expect(main).not.toBeNull();

    // Theme swatches expose aria-pressed
    const themeBtns = Array.from(document.querySelectorAll('header button[aria-label^="Switch to "]'));
    expect(themeBtns.length).toBeGreaterThan(0);
    expect(themeBtns.some((b) => b.getAttribute("aria-pressed") === "true")).toBe(true);
    expect(themeBtns.every((b) => b.hasAttribute("aria-pressed"))).toBe(true);

    // Quick colours presets expose aria-pressed
    const classicBlackBtn = screen.getByText("Classic black").closest("button");
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");

    // Seg radiogroups have accessible names via aria-labelledby
    const radiogroups = Array.from(document.querySelectorAll('[role="radiogroup"]'));
    expect(radiogroups.length).toBeGreaterThanOrEqual(2);
    for (const rg of radiogroups) {
      const labelledBy = rg.getAttribute("aria-labelledby");
      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy!)).not.toBeNull();
    }

    // FAQ open region is labelled by its trigger
    const faqPanel = document.getElementById("faq-panel-0");
    expect(faqPanel).toHaveAttribute("role", "region");
    expect(faqPanel).toHaveAttribute("aria-labelledby", "faq-trigger-0");
    expect(document.getElementById("faq-trigger-0")).toHaveTextContent("Are my codes generated on a server?");

    // Anatomy list buttons expose aria-expanded and aria-pressed
    const anatomyBtn = document.querySelector('#anatomy button[aria-controls="anatomy-panel-finder"]');
    expect(anatomyBtn).toHaveAttribute("aria-expanded", "true");
    expect(anatomyBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("renders ErrorBoundary fallback and recovers on reset", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onReset = vi.fn();

    render(<RecoveryHarness onReset={onReset} />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Simulated render crash")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reload page/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Reset studio/i }));

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Recovered studio view")).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
