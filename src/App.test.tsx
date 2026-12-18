import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { THEMES } from "./lib/themes";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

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

  it("reacts to live prefers-reduced-motion MediaQueryList changes in Decode", () => {
    let matches = false;
    const listeners = new Set<(e: MediaQueryListEvent) => void>();
    window.matchMedia = vi.fn((query: string) => ({
      get matches() {
        return query.includes("prefers-reduced-motion") ? matches : false;
      },
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        if (typeof cb === "function") listeners.add(cb as (e: MediaQueryListEvent) => void);
      },
      removeEventListener: (_event: string, cb: EventListenerOrEventListenerObject) => {
        if (typeof cb === "function") listeners.delete(cb as (e: MediaQueryListEvent) => void);
      },
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    const { container } = render(<Decode text="Pick, style, print." />);
    const visual = container.querySelector('[aria-hidden="true"]');
    expect(visual?.textContent).not.toBe("Pick, style, print.");

    act(() => {
      matches = true;
      listeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });

    expect(visual?.textContent).toBe("Pick, style, print.");
  });

  it("supports legacy MediaQueryList addListener/removeListener fallback", () => {
    const legacyListeners = new Set<(e: MediaQueryListEvent) => void>();
    const removeListener = vi.fn((cb: (e: MediaQueryListEvent) => void) => {
      legacyListeners.delete(cb);
    });
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: (cb: (e: MediaQueryListEvent) => void) => legacyListeners.add(cb),
      removeListener,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    function Probe() {
      const reduced = usePrefersReducedMotion();
      return <span data-testid="motion-state">{reduced ? "reduced" : "full"}</span>;
    }

    const { unmount } = render(<Probe />);
    expect(screen.getByTestId("motion-state")).toHaveTextContent("full");

    act(() => {
      legacyListeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });
    expect(screen.getByTestId("motion-state")).toHaveTextContent("reduced");

    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it("catches render errors in ErrorBoundary and recovers without losing surrounding controls", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;

    function FragileStudio() {
      if (shouldThrow) {
        throw new Error("Simulated render crash");
      }
      return <div>Studio recovered</div>;
    }

    render(
      <div>
        <header>
          <button type="button">Theme control</button>
        </header>
        <ErrorBoundary>
          <FragileStudio />
        </ErrorBoundary>
      </div>,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong in the studio")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Theme control" })).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Studio recovered")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Theme control" })).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
