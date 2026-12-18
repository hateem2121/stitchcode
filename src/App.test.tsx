import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { DEFAULT_FORMS, buildPayload } from "./lib/payloads";
import { DEFAULT_STYLE } from "./lib/style";
import { openVault, setPassphrase, vaultSet, __resetVaultForTests } from "./lib/crypto";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe("App component smoke tests", () => {
  beforeEach(async () => {
    localStorage.clear();
    __resetVaultForTests();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stitchcode-vault");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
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

  it("renders history summaries and Restore buttons, supports Undo delete at original index, and confirms Clear all", async () => {
    const user = userEvent.setup();
    await openVault();
    const wifiForms = {
      ...DEFAULT_FORMS,
      wifi: { ssid: "Home Wi-Fi", password: "secret", encryption: "WPA" as const, hidden: false },
    };
    const vcardForms = {
      ...DEFAULT_FORMS,
      vcard: { ...DEFAULT_FORMS.vcard, firstName: "Alex", lastName: "Chen" },
    };
    const textForms = {
      ...DEFAULT_FORMS,
      text: "Treasure clue",
    };

    const seeded = [
      {
        id: "h-0",
        ts: Date.now() - 30_000,
        type: "url" as const,
        forms: DEFAULT_FORMS,
        style: DEFAULT_STYLE,
        payload: buildPayload("url", DEFAULT_FORMS),
      },
      {
        id: "h-1",
        ts: Date.now() - 120_000,
        type: "wifi" as const,
        forms: wifiForms,
        style: DEFAULT_STYLE,
        payload: buildPayload("wifi", wifiForms),
      },
      {
        id: "h-2",
        ts: Date.now() - 300_000,
        type: "vcard" as const,
        forms: vcardForms,
        style: DEFAULT_STYLE,
        payload: buildPayload("vcard", vcardForms),
      },
      {
        id: "h-3",
        ts: Date.now() - 600_000,
        type: "text" as const,
        forms: textForms,
        style: DEFAULT_STYLE,
        payload: buildPayload("text", textForms),
      },
    ];
    await vaultSet("history", seeded);

    render(<App />);
    expect(await screen.findByText("Alex Chen", {}, { timeout: 15_000 })).toBeInTheDocument();

    const historyRegion = screen.getByText("Recent builds").closest("div")!.parentElement!;
    const initialCards = within(historyRegion).getAllByRole("article");
    expect(initialCards).toHaveLength(4);
    expect(within(initialCards[1]).getByText("Home Wi-Fi")).toBeInTheDocument();
    expect(within(initialCards[2]).getByText("Alex Chen")).toBeInTheDocument();
    expect(within(initialCards[3]).getByText("Treasure clue")).toBeInTheDocument();

    // Every history card has a visible Restore button
    const restoreButtons = within(historyRegion).getAllByRole("button", { name: /Restore/i });
    expect(restoreButtons.length).toBe(4);

    // Delete item at index 2 ("Alex Chen") and undo to restore at original index
    await user.click(screen.getByRole("button", { name: "Delete Alex Chen from history" }));
    expect(screen.queryByText("Alex Chen")).not.toBeInTheDocument();
    expect(screen.getByText("Build removed from history")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Alex Chen")).toBeInTheDocument();

    const cards = within(historyRegion).getAllByRole("article");
    expect(within(cards[1]).getByText("Home Wi-Fi")).toBeInTheDocument();
    expect(within(cards[2]).getByText("Alex Chen")).toBeInTheDocument();
    expect(within(cards[3]).getByText("Treasure clue")).toBeInTheDocument();

    // Clear all opens confirmation dialog; Cancel preserves items
    await user.click(screen.getByRole("button", { name: /Clear all/i }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Clear all 4 saved builds?")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByText("Alex Chen")).toBeInTheDocument();

    // Confirming Clear all empties history
    await user.click(screen.getByRole("button", { name: /Clear all/i }));
    const confirmDialog = screen.getByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Clear all" }));
    expect(screen.queryByText("Alex Chen")).not.toBeInTheDocument();
  }, 30_000);

  it("gates Remove passphrase behind a confirmation dialog", async () => {
    const user = userEvent.setup();
    await openVault();
    await setPassphrase("super-secret-pass");

    render(<App />);
    const summary = await screen.findByText(
      /History is passphrase-protected on this device/i,
      {},
      { timeout: 15_000 },
    );
    await user.click(summary);

    const removeBtn = screen.getByRole("button", { name: "Remove passphrase" });
    await user.click(removeBtn);

    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Remove passphrase protection?")).toBeInTheDocument();
    expect(within(dialog).getByText(/AES-256-GCM encryption/i)).toBeInTheDocument();

    // Cancel keeps passphrase protection
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByText(/History is passphrase-protected on this device/i)).toBeInTheDocument();

    // Confirm removes passphrase protection
    await user.click(removeBtn);
    const confirmDialog = screen.getByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Remove passphrase" }));
    expect(
      await screen.findByText(/Protect your history with a passphrase/i, {}, { timeout: 15_000 }),
    ).toBeInTheDocument();
  }, 30_000);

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
