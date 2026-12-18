import { describe, it, expect } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import App from "./App";

describe("App component smoke tests", () => {
  it("renders main header, navigation, and studio section", async () => {
    render(<App />);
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

  it("preserves single-code form state across Single/Bulk switches and proofs selected bulk rows", async () => {
    render(<App />);
    await act(async () => {});

    // Enter a custom URL in Single mode
    const urlInput = screen.getByPlaceholderText("your-site.com") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "https://my-single-link.example" } });
    expect(urlInput.value).toBe("https://my-single-link.example");

    // Switch to Bulk mode
    fireEvent.click(screen.getByRole("radio", { name: "Bulk" }));
    expect(screen.getByText("Download ZIP (PNG)")).toBeInTheDocument();
    expect(screen.getByText("Download ZIP (SVG)")).toBeInTheDocument();

    // Paste two valid URLs and one invalid URL
    const pasteBox = screen.getByPlaceholderText(/example\.com\/badge-1/i);
    fireEvent.change(pasteBox, {
      target: {
        value: "https://example.com/one\njavascript:bad\nhttps://example.com/two",
      },
    });

    expect(screen.getByText("2 valid")).toBeInTheDocument();
    expect(screen.getByText("1 error")).toBeInTheDocument();
    expect(screen.getByText(/URLs start with http/i)).toBeInTheDocument();

    // Clicking row #3 updates the active preview indicator in PreviewPanel
    fireEvent.click(screen.getByText("https://example.com/two"));
    expect(screen.getByText(/Proofing row #3 of 3/)).toBeInTheDocument();

    // Switch back to Single mode and verify original URL is preserved
    fireEvent.click(screen.getByRole("radio", { name: "Single" }));
    const restoredInput = screen.getByPlaceholderText("your-site.com") as HTMLInputElement;
    expect(restoredInput.value).toBe("https://my-single-link.example");
  }, 15000);
});
