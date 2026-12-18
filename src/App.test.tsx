import { describe, it, expect } from "vitest";
import { render, screen, act, within, fireEvent } from "@testing-library/react";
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

  it("toggles the mobile navigation drawer with accessible links, theme controls, and Escape dismissal", async () => {
    render(<App />);
    await act(async () => {});

    const toggle = screen.getByRole("button", { name: "Open navigation menu" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "mobile-nav-drawer");
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName("Close navigation menu");

    const drawer = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(within(drawer).getByRole("link", { name: "Make a code" })).toHaveAttribute("href", "#studio");
    expect(within(drawer).getByRole("link", { name: "Inside a code" })).toHaveAttribute("href", "#anatomy");
    expect(within(drawer).getByRole("link", { name: "Tips" })).toHaveAttribute("href", "#checklist");
    expect(within(drawer).getByRole("link", { name: "Questions" })).toHaveAttribute("href", "#faq");
    expect(within(drawer).getByText("100% offline")).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "Random theme" })).toBeInTheDocument();

    // Pressing Escape closes the drawer and returns focus to the toggle button
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(toggle);

    // Re-open and click a navigation link to verify it closes the drawer
    fireEvent.click(toggle);
    const reopenedDrawer = screen.getByRole("navigation", { name: "Mobile navigation" });
    fireEvent.click(within(reopenedDrawer).getByRole("link", { name: "Tips" }));
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  }, 15_000);
});
