import { describe, it, expect } from "vitest";
import { render, screen, act, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { THEMES } from "./lib/themes";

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

  it("orders desktop navigation links to match page section order", async () => {
    render(<App />);
    await act(async () => {});

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Make a code", "#studio"],
      ["Tips", "#checklist"],
      ["Inside a code", "#anatomy"],
      ["Questions", "#faq"],
    ]);
  });

  it("opens the mobile theme popover with all themes and Random theme", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const trigger = screen.getByRole("button", { name: "Switch color theme" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const menu = screen.getByRole("menu", { name: "Color themes" });
    for (const t of THEMES) {
      expect(within(menu).getByText(t.name)).toBeInTheDocument();
    }
    expect(within(menu).getByRole("menuitem", { name: "Random theme" })).toBeInTheDocument();

    // Selecting a theme closes the menu and applies the theme
    await user.click(within(menu).getByText("Teal Wave & Lagoon"));
    expect(screen.queryByRole("menu", { name: "Color themes" })).not.toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe("teal");
  });

  it("opens the mobile Radix Dialog navigation drawer with ordered links and offline badge", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const menuBtn = screen.getByRole("button", { name: "Open navigation menu" });
    await user.click(menuBtn);

    const dialog = screen.getByRole("dialog", { name: "Navigation menu" });
    const mobileNav = within(dialog).getByRole("navigation", { name: "Mobile navigation" });
    const links = within(mobileNav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Make a code", "#studio"],
      ["Tips", "#checklist"],
      ["Inside a code", "#anatomy"],
      ["Questions", "#faq"],
    ]);
    expect(within(dialog).getByText("100% offline")).toBeInTheDocument();

    // Clicking a link closes the drawer
    await user.click(links[1]);
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();
  });
});
