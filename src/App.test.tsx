import { describe, it, expect } from "vitest";
import { render, screen, act } from "@testing-library/react";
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

  it("orders header navigation links to match page section DOM order", async () => {
    const { container } = render(<App />);
    await act(async () => {});

    const navLinks = Array.from(container.querySelectorAll("header nav a")).map((a) => ({
      label: a.textContent?.trim(),
      href: a.getAttribute("href"),
    }));

    expect(navLinks).toEqual([
      { label: "Make a code", href: "#studio" },
      { label: "Tips", href: "#checklist" },
      { label: "Inside a code", href: "#anatomy" },
      { label: "Questions", href: "#faq" },
    ]);
  });

  it("renders compact banner and core studio cards immediately without Reveal wrappers", async () => {
    const { container } = render(<App />);
    await act(async () => {});

    // Compact banner includes quick jump link to #checklist
    const tipsLink = container.querySelector('#top a[href="#checklist"]');
    expect(tipsLink).toBeInTheDocument();

    // Core studio heading renders plain text immediately (no Decode scramble)
    expect(screen.getByRole("heading", { name: "Pick, style, print." })).toBeInTheDocument();

    // Core studio cards are not wrapped in .reveal scroll-delay containers
    const studio = container.querySelector("#studio");
    expect(studio).toBeInTheDocument();
    const preview = container.querySelector("#preview");
    expect(preview).toBeInTheDocument();
    expect(preview?.closest(".reveal")).toBeNull();
    const styleCard = container.querySelector("#style");
    expect(styleCard).toBeInTheDocument();
    expect(styleCard?.closest(".reveal")).toBeNull();
  });
});
