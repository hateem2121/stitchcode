import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { SITE_URL } from "./lib/site";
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

    // Initial URL defaults to canonical SITE_URL
    expect(screen.getByPlaceholderText("your-site.com")).toHaveValue(SITE_URL);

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
  }, 15_000);

  it("gates exports on invalid Wi-Fi form and shows inline errors on blur", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("tab", { name: /wi-fi/i }));

    // Exports are immediately disabled for invalid Wi-Fi state
    expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeDisabled();
    expect(screen.getByTitle("Copy to clipboard")).toBeDisabled();
    expect(screen.getByTitle("Open a ready-to-print sheet")).toBeDisabled();
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();

    const ssidInput = screen.getByLabelText("Network name (SSID)");
    const passInput = screen.getByLabelText("Password");
    expect(ssidInput).not.toHaveAttribute("aria-invalid");

    fireEvent.blur(ssidInput);
    fireEvent.blur(passInput);

    expect(ssidInput).toHaveAttribute("aria-invalid", "true");
    expect(passInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("2 fields need fixing")).toBeInTheDocument();
  }, 15_000);

  it("does not show Plain HTTP warning for Cool site preset", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    await user.click(screen.getByRole("button", { name: /cool site/i }));

    expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("wikipedia.org/wiki/QR_code");
    expect(screen.queryByText(/Plain HTTP/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save image/i })).toBeEnabled();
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
