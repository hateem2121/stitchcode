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
  });

  it("renders compact utility banner linking to #checklist and tool-first split studio without reveal hiding", async () => {
    render(<App />);
    await act(async () => {});

    const tipsLink = screen.getByRole("link", { name: /see the tips/i });
    expect(tipsLink).toHaveAttribute("href", "#checklist");

    const studio = document.getElementById("studio");
    expect(studio).not.toBeNull();
    expect(studio?.querySelector(".reveal")).toBeNull();

    // All three studio cards are present inside #studio
    expect(screen.getByText("01 · What it says")).toBeInTheDocument();
    expect(screen.getByText("02 · Make it yours")).toBeInTheDocument();
    expect(screen.getByText("03 · Your QR code")).toBeInTheDocument();

    // Typing updates live preview SVG
    const previewCard = document.getElementById("preview");
    const svgBefore = previewCard?.querySelector(".qr-live")?.innerHTML;
    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "https://example.org/updated-live" } });
    const svgAfter = previewCard?.querySelector(".qr-live")?.innerHTML;
    expect(svgAfter).toBeTruthy();
    expect(svgAfter).not.toBe(svgBefore);
  });

  it("expands the compact mobile preview bar to reveal quick export controls", async () => {
    render(<App />);
    await act(async () => {});

    expect(document.getElementById("mobile-preview-drawer")).toBeNull();
    const toggleBtn = screen.getByRole("button", { name: /export/i });
    fireEvent.click(toggleBtn);
    const drawer = document.getElementById("mobile-preview-drawer");
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain("Save image");
    expect(drawer?.textContent).toContain("Save SVG");
    expect(drawer?.querySelector('a[href="#preview"]')).not.toBeNull();
  });
});
