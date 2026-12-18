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

  it("enforces 24px minimum target size attributes on header links, Tip triggers, and Quick colours", async () => {
    render(<App />);
    await act(async () => {});

    for (const label of ["Make a code", "Inside a code", "Tips", "Questions"]) {
      const link = screen.getByRole("link", { name: label });
      expect(link).toHaveClass("inline-flex", "min-h-6", "items-center", "py-1");
    }

    const tipButtons = screen.getAllByRole("button", { name: "More info" });
    expect(tipButtons.length).toBeGreaterThan(0);
    for (const btn of tipButtons) {
      expect(btn).toHaveAttribute("type", "button");
      expect(btn).toHaveClass("inline-flex", "min-h-6", "min-w-6", "items-center", "justify-center");
    }

    const honeyPreset = screen.getByTitle("Honey");
    expect(honeyPreset).toHaveClass("min-h-6", "py-1.5");
    expect(honeyPreset.parentElement).toHaveClass("gap-2");
  });
});
