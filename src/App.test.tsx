import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { contrastRatio } from "./lib/qr";
import { THEMES, type ThemeId } from "./lib/themes";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";

const indexCss = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

function parseThemeTokens(css: string, theme: ThemeId): Record<string, string> {
  const match = css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`Theme block not found for "${theme}"`);
  const tokens: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const tokenMatch = line.match(/(--t-[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6})/);
    if (tokenMatch) {
      tokens[tokenMatch[1]] = tokenMatch[2];
    }
  }
  return tokens;
}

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

describe("Theme token WCAG 2.2 AA contrast", () => {
  for (const theme of THEMES) {
    it(`meets >= 4.5:1 contrast for ${theme.id} muted, accent, and active Seg tokens`, () => {
      const tokens = parseThemeTokens(indexCss, theme.id);

      for (const surface of ["--t-bg", "--t-surface", "--t-surface2"] as const) {
        expect(
          contrastRatio(tokens["--t-ink-muted"], tokens[surface]),
          `${theme.id} --t-ink-muted (${tokens["--t-ink-muted"]}) on ${surface} (${tokens[surface]})`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      expect(
        contrastRatio(tokens["--t-accent-ink"], tokens["--t-accent"]),
        `${theme.id} --t-accent-ink (${tokens["--t-accent-ink"]}) on --t-accent (${tokens["--t-accent"]})`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        contrastRatio(tokens["--t-bg"], tokens["--t-ink"]),
        `${theme.id} active Seg text --t-bg (${tokens["--t-bg"]}) on --t-ink (${tokens["--t-ink"]})`,
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("Seg active contrast and keyboard navigation", () => {
  it("uses light text-bg on active Seg pills and supports arrow-key selection in StylePanel", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const dotGroup = screen.getByRole("radiogroup", { name: "Dot shape" });
    const square = within(dotGroup).getByRole("radio", { name: "Square" });
    const rounded = within(dotGroup).getByRole("radio", { name: "Rounded" });
    const dots = within(dotGroup).getByRole("radio", { name: "Dots" });

    expect(square).toHaveAttribute("aria-checked", "true");
    expect(square).toHaveClass("text-bg");
    expect(square).not.toHaveClass("text-accent-ink");

    square.focus();
    await user.keyboard("{ArrowRight}");
    expect(rounded).toHaveAttribute("aria-checked", "true");
    expect(rounded).toHaveFocus();
    expect(rounded).toHaveClass("text-bg");

    await user.keyboard("{End}");
    expect(dots).toHaveAttribute("aria-checked", "true");
    expect(dots).toHaveFocus();

    await user.keyboard("{Home}");
    expect(square).toHaveAttribute("aria-checked", "true");
    expect(square).toHaveFocus();

    const cornerGroup = screen.getByRole("radiogroup", { name: "Corner squares" });
    const cornerSquare = within(cornerGroup).getByRole("radio", { name: "Square" });
    const cornerRounded = within(cornerGroup).getByRole("radio", { name: "Rounded" });

    expect(cornerSquare).toHaveAttribute("aria-checked", "true");
    expect(cornerSquare).toHaveClass("text-bg");

    cornerSquare.focus();
    await user.keyboard("{ArrowLeft}");
    expect(cornerRounded).toHaveAttribute("aria-checked", "true");
    expect(cornerRounded).toHaveFocus();
  });

  it("uses shared Seg radiogroup with arrow-key selection for Wi-Fi Security", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: "Wi-Fi" }));

    const securityGroup = screen.getByRole("radiogroup", { name: "Security" });
    const wpa = within(securityGroup).getByRole("radio", { name: "WPA/WPA2" });
    const wep = within(securityGroup).getByRole("radio", { name: "WEP" });
    const open = within(securityGroup).getByRole("radio", { name: "Open" });
    const passwordInput = screen.getByLabelText("Password");

    expect(wpa).toHaveAttribute("aria-checked", "true");
    expect(wpa).toHaveClass("text-bg");
    expect(passwordInput).not.toBeDisabled();

    wpa.focus();
    await user.keyboard("{ArrowRight}");
    expect(wep).toHaveAttribute("aria-checked", "true");
    expect(wep).toHaveFocus();
    expect(wep).toHaveClass("text-bg");

    await user.keyboard("{ArrowRight}");
    expect(open).toHaveAttribute("aria-checked", "true");
    expect(open).toHaveFocus();
    expect(passwordInput).toBeDisabled();

    await user.keyboard("{ArrowLeft}");
    expect(wep).toHaveAttribute("aria-checked", "true");
    expect(wep).toHaveFocus();
    expect(passwordInput).not.toBeDisabled();
  });
});
