import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { DEFAULT_STYLE } from "./lib/style";
import { DEFAULT_FORMS } from "./lib/payloads";
import { openVault, vaultSet, __resetVaultForTests } from "./lib/crypto";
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

  it("loads legacy history items without transparentBg and restores transparentBg builds", async () => {
    const user = userEvent.setup();
    __resetVaultForTests();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stitchcode-vault");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    const status = await openVault();
    expect(status).toBe("ready");
    const { transparentBg: _omit, ...legacyStyle } = DEFAULT_STYLE;
    void _omit;
    await vaultSet("history", [
      {
        id: "transparent-build",
        ts: Date.now() - 1000,
        type: "url",
        forms: DEFAULT_FORMS,
        style: { ...DEFAULT_STYLE, fg: "#16336f", transparentBg: true },
        payload: "https://stitchcode.run/transparent",
      },
      {
        id: "legacy-build",
        ts: Date.now() - 5000,
        type: "url",
        forms: DEFAULT_FORMS,
        style: legacyStyle,
        payload: "https://stitchcode.run/legacy",
      },
    ]);

    render(<App />);
    const restoreButtons = await waitFor(
      () => {
        const btns = screen.getAllByTitle("Restore this build");
        expect(btns.length).toBeGreaterThanOrEqual(2);
        return btns;
      },
      { timeout: 5000 },
    );

    const toggle = screen.getByRole("checkbox", { name: /transparent background/i });
    Element.prototype.scrollIntoView = () => {};

    // Restore transparent build -> checkbox becomes checked
    await user.click(restoreButtons[0]);
    expect(toggle).toBeChecked();

    // Restore legacy build without transparentBg -> defaults to false without error
    await user.click(restoreButtons[1]);
    expect(toggle).not.toBeChecked();
  }, 15_000);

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
