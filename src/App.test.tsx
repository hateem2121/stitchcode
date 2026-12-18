import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, within } from "@testing-library/react";
import App from "./App";
import { DEFAULT_FORMS, buildPayload } from "./lib/payloads";
import { DEFAULT_STYLE } from "./lib/style";
import * as cryptoLib from "./lib/crypto";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe("App component smoke tests", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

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

  it("renders labeled history cards and supports Undo for single delete and Clear all", async () => {
    const now = Date.now();
    const formsA = { ...DEFAULT_FORMS, url: "https://first.example" };
    const formsB = {
      ...DEFAULT_FORMS,
      wifi: { ssid: "Studio-Guest", password: "pass", encryption: "WPA" as const, hidden: false },
    };
    const formsC = {
      ...DEFAULT_FORMS,
      vcard: { ...DEFAULT_FORMS.vcard, firstName: "Ada", lastName: "Lovelace" },
    };

    const seedHistory = [
      {
        id: "h-1",
        ts: now - 120_000,
        type: "url" as const,
        forms: formsA,
        style: DEFAULT_STYLE,
        payload: buildPayload("url", formsA),
      },
      {
        id: "h-2",
        ts: now - 480_000,
        type: "wifi" as const,
        forms: formsB,
        style: DEFAULT_STYLE,
        payload: buildPayload("wifi", formsB),
      },
      {
        id: "h-3",
        ts: now - 900_000,
        type: "vcard" as const,
        forms: formsC,
        style: DEFAULT_STYLE,
        payload: buildPayload("vcard", formsC),
      },
    ];

    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue(seedHistory);
    vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);

    render(<App />);
    await act(async () => {});

    // Verify all 3 cards display their human-readable summary, type, timestamp, restore, and delete controls
    const historyStrip = screen.getByRole("region", { name: "Recent builds" });
    const cards = within(historyStrip).getAllByRole("article");
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText("https://first.example")).toBeInTheDocument();
    expect(within(cards[0]).getByText(/url · 2m ago/i)).toBeInTheDocument();
    expect(within(cards[1]).getByText("Studio-Guest")).toBeInTheDocument();
    expect(within(cards[2]).getByText("Ada Lovelace")).toBeInTheDocument();

    // Delete the middle card and verify Undo restores it in its original index (1)
    const deleteMiddle = within(historyStrip).getByRole("button", {
      name: "Delete Studio-Guest from history",
    });
    expect(deleteMiddle.className).toContain("min-h-[32px]");
    expect(deleteMiddle.className).toContain("min-w-[32px]");
    fireEvent.click(deleteMiddle);

    expect(within(historyStrip).getAllByRole("article")).toHaveLength(2);
    expect(within(historyStrip).queryByText("Studio-Guest")).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByText("Build removed from history").parentElement!).getByRole("button", {
        name: "Undo",
      }),
    );

    const restoredCards = within(historyStrip).getAllByRole("article");
    expect(restoredCards).toHaveLength(3);
    expect(within(restoredCards[0]).getByText("https://first.example")).toBeInTheDocument();
    expect(within(restoredCards[1]).getByText("Studio-Guest")).toBeInTheDocument();
    expect(within(restoredCards[2]).getByText("Ada Lovelace")).toBeInTheDocument();

    // Clear all empties history and Undo restores the full list
    fireEvent.click(screen.getByRole("button", { name: /Clear all/i }));
    expect(screen.queryByRole("region", { name: "Recent builds" })).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByText("History cleared").parentElement!).getByRole("button", {
        name: "Undo",
      }),
    );
    expect(
      within(screen.getByRole("region", { name: "Recent builds" })).getAllByRole("article"),
    ).toHaveLength(3);
  }, 15_000);

  it("does not create duplicate autosave entries when restoring a build or undoing a preset", async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const formsA = { ...DEFAULT_FORMS, url: "https://first.example" };
      const formsB = {
        ...DEFAULT_FORMS,
        wifi: { ssid: "Studio-Guest", password: "pass", encryption: "WPA" as const, hidden: false },
      };

      const seedHistory = [
        {
          id: "h-1",
          ts: now - 60_000,
          type: "url" as const,
          forms: formsA,
          style: DEFAULT_STYLE,
          payload: buildPayload("url", formsA),
        },
        {
          id: "h-2",
          ts: now - 120_000,
          type: "wifi" as const,
          forms: formsB,
          style: DEFAULT_STYLE,
          payload: buildPayload("wifi", formsB),
        },
      ];

      vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
      vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
      vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue(seedHistory);
      vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);

      render(<App />);
      await act(async () => {});

      const historyStrip = screen.getByRole("region", { name: "Recent builds" });
      expect(within(historyStrip).getAllByRole("article")).toHaveLength(2);

      // Click Restore on the second card (Studio-Guest)
      fireEvent.click(within(historyStrip).getByRole("button", { name: "Restore Studio-Guest" }));

      // Advance past the 600ms autosave debounce
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      // Still 2 items — restoring did not create a duplicate autosave entry
      expect(within(historyStrip).getAllByRole("article")).toHaveLength(2);
      expect(screen.getByDisplayValue("Studio-Guest")).toBeInTheDocument();

      // Click a quick idea ("Cool site"), wait past autosave, then click Undo
      fireEvent.click(screen.getByRole("button", { name: "Cool site" }));
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(within(historyStrip).getAllByRole("article")).toHaveLength(3);

      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      // Restored back to Studio-Guest without appending a duplicate Studio-Guest entry
      expect(screen.getByDisplayValue("Studio-Guest")).toBeInTheDocument();
      expect(within(historyStrip).getAllByRole("article")).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  }, 15_000);

  it("requires two-step inline confirmation before removing passphrase", async () => {
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(true);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue([]);
    vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);
    const removeSpy = vi.spyOn(cryptoLib, "removePassphrase").mockResolvedValue(undefined);

    render(<App />);
    await act(async () => {});

    // Open privacy details panel
    fireEvent.click(screen.getByText("History is passphrase-protected on this device"));

    // Step 1: clicking Remove passphrase shows inline confirmation, does NOT call removePassphrase yet
    fireEvent.click(screen.getByRole("button", { name: "Remove passphrase" }));
    expect(removeSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Confirm removal" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();

    // Clicking Cancel closes inline confirmation without calling removePassphrase
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(removeSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Confirm removal" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove passphrase" })).toBeInTheDocument();

    // Step 2: clicking Remove passphrase then Confirm removal calls removePassphrase
    fireEvent.click(screen.getByRole("button", { name: "Remove passphrase" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm removal" }));
    });
    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Protect your history with a passphrase")).toBeInTheDocument();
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
