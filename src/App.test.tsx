import { describe, it, expect } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { THEMES } from "./lib/themes";

describe("App component smoke tests", () => {
  it("renders main header, navigation, studio section, and default stitchcode.run URL", async () => {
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

    // Default URL is https://stitchcode.run
    const urlInput = screen.getByPlaceholderText("your-site.com");
    expect(urlInput).toHaveValue("https://stitchcode.run");
    expect(screen.getByRole("button", { name: /Save image/i })).not.toBeDisabled();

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

  it("gates QR generation and disables exports when switching to empty Wi-Fi tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: /Wi-Fi/i }));

    expect(screen.getByText("Needs input")).toBeInTheDocument();
    expect(screen.getByText("2 fields needed")).toBeInTheDocument();
    expect(screen.getAllByText("Network name (SSID) is required").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Password required for WPA / WEP").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save SVG/i })).toBeDisabled();
  });

  it("shows validation error for ftp:// URL and hides Plain HTTP warning for Cool site", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "ftp://example.com" } });

    expect(screen.getAllByText("URLs start with http:// or https://").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Needs input")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Cool site/i }));
    expect(urlInput).toHaveValue("wikipedia.org/wiki/QR_code");
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Needs input")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save image/i })).not.toBeDisabled();
  });

  it("uses plain user-facing copy with no legacy branding or internal jargon", async () => {
    render(<App />);
    await act(async () => {});

    const bodyText = document.body.textContent ?? "";
    expect(bodyText).not.toMatch(/qrsmith\.studio/i);
    expect(bodyText).not.toMatch(/AES-256-GCM/i);
    expect(bodyText).not.toMatch(/PBKDF2/i);
    expect(bodyText).not.toMatch(/obfuscat/i);
    expect(bodyText).not.toMatch(/\bInlay\b/);
    expect(bodyText).not.toMatch(/Stitch mode/i);
    expect(bodyText).not.toMatch(/\bMP-\d+/);

    for (const theme of THEMES) {
      expect(theme.name).not.toMatch(/MP-\d+/);
      expect(theme.tag).not.toMatch(/MP-\d+/);
    }
  });
});
