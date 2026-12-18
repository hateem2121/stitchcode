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
