import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import React from "react";
import { hydrateRoot } from "react-dom/client";
import App from "./App";
import { render as renderServer } from "./entry-server";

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

  it("wraps primary sections in a single <main> landmark between header and footer", async () => {
    const { container } = render(<App />);
    await act(async () => {});

    const mains = container.querySelectorAll("main");
    expect(mains).toHaveLength(1);
    const main = mains[0];
    const header = container.querySelector("header");
    const footer = container.querySelector("footer");
    expect(header).toBeInTheDocument();
    expect(footer).toBeInTheDocument();
    expect(main.contains(header)).toBe(false);
    expect(main.contains(footer)).toBe(false);
    expect(main.querySelector("#top")).toBeInTheDocument();
    expect(main.querySelector("#studio")).toBeInTheDocument();
    expect(main.querySelector("#checklist")).toBeInTheDocument();
    expect(main.querySelector("#anatomy")).toBeInTheDocument();
    expect(main.querySelector("#faq")).toBeInTheDocument();
  });

  it("pre-renders full HTML with <main> and <h1> via entry-server", () => {
    const html = renderServer();
    expect(html).toContain('<main id="main-content"');
    expect(html).toContain("<h1");
    expect(html).toContain("Codes that scan");
    expect(html).toContain("id=\"studio\"");
  });

  it("hydrates pre-rendered HTML with zero React hydration warnings", async () => {
    const html = renderServer();
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.appendChild(container);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onRecoverableError = vi.fn();

    let root: ReturnType<typeof hydrateRoot> | null = null;
    try {
      await act(async () => {
        root = hydrateRoot(
          container,
          <React.StrictMode>
            <App />
          </React.StrictMode>,
          { onRecoverableError },
        );
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      const hydrationErrors = errorSpy.mock.calls.filter((args) =>
        args.some((a) => typeof a === "string" && a.toLowerCase().includes("hydrat")),
      );
      expect(hydrationErrors).toEqual([]);
    } finally {
      await act(async () => {
        root?.unmount();
      });
      errorSpy.mockRestore();
      container.remove();
    }
  });
});
