import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import App from "./App";
import * as cryptoLib from "./lib/crypto";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";

const originalMatchMedia = window.matchMedia;

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.useRealTimers();
  vi.restoreAllMocks();
  cryptoLib.__resetVaultForTests();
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

describe("Workbench vault fallback and passphrase hardening", () => {
  it("runs in session-only mode with zero storage-full toasts when vault is unavailable", async () => {
    vi.useFakeTimers();
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("unavailable");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
    const setSpy = vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    // Advance past autosave (600ms) + persistence debounce (300ms)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(setSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/browser storage is full/i)).not.toBeInTheDocument();
    expect(screen.getByText("Recent builds")).toBeInTheDocument();
    expect(screen.getByText("Session only · browser storage unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Protect your history with a passphrase/i)).not.toBeInTheDocument();

    // Edit URL to create a second in-memory build
    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "https://example.org/second" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    expect(setSpy).not.toHaveBeenCalled();
    expect(screen.queryByText(/browser storage is full/i)).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Delete from history")).toHaveLength(2);

    // Delete one item
    fireEvent.click(screen.getAllByLabelText("Delete from history")[0]);
    expect(screen.getAllByLabelText("Delete from history")).toHaveLength(1);

    // Restore remaining item
    fireEvent.click(screen.getByTitle("Restore this build"));
    expect(screen.getByText("Build restored from history")).toBeInTheDocument();

    // Clear all
    fireEvent.click(screen.getByRole("button", { name: /clear all/i }));
    expect(screen.queryByLabelText("Delete from history")).not.toBeInTheDocument();
    expect(screen.getByText(/session only \(browser storage unavailable\)/i)).toBeInTheDocument();
  });

  it("retries half-history once on QuotaExceededError and deduplicates storage-full toasts", async () => {
    vi.useFakeTimers();
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue([]);
    const quotaErr = new DOMException("Storage full", "QuotaExceededError");
    const setSpy = vi.spyOn(cryptoLib, "vaultSet").mockRejectedValue(quotaErr);

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    // Trigger initial autosave + persistence
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    // 1 initial attempt + 1 half-history retry
    expect(setSpy).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("Couldn't save history — browser storage is full")).toHaveLength(1);

    // Edit again while toast is still active (< 3200ms)
    const urlInput = screen.getByPlaceholderText("your-site.com");
    fireEvent.change(urlInput, { target: { value: "https://example.org/another" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    // Toast must stay deduplicated (still 1 visible toast)
    expect(screen.getAllByText("Couldn't save history — browser storage is full")).toHaveLength(1);
  });

  it("falls back to session-only mode on non-quota persistence failures without storage-full toast", async () => {
    vi.useFakeTimers();
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue([]);
    const setSpy = vi.spyOn(cryptoLib, "vaultSet").mockRejectedValue(new Error("IDB closed"));

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    // Non-quota error must NOT trigger half-history retry or storage-full toast
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/browser storage is full/i)).not.toBeInTheDocument();
    expect(screen.getByText("Session only · browser storage unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/Protect your history with a passphrase/i)).not.toBeInTheDocument();
  });

  it("hardens unlock form with busy state, preserved input on failure, and error handling", async () => {
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("locked");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(true);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue([]);
    vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);

    const firstAttempt = createDeferred<boolean>();
    const unlockSpy = vi
      .spyOn(cryptoLib, "unlockVault")
      .mockReturnValueOnce(firstAttempt.promise);

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    const input = screen.getByLabelText("History passphrase") as HTMLInputElement;
    const btn = screen.getByRole("button", { name: /unlock/i });

    fireEvent.change(input, { target: { value: "wrong-pass" } });
    fireEvent.submit(input.closest("form")!);

    // Busy state while PBKDF2 runs
    expect(input).toBeDisabled();
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent(/unlocking/i);

    // Wrong passphrase keeps user input intact
    await act(async () => {
      firstAttempt.resolve(false);
      await Promise.resolve();
    });

    expect(screen.getByText("Wrong passphrase — try again")).toBeInTheDocument();
    expect(input).not.toBeDisabled();
    expect(input.value).toBe("wrong-pass");

    // Unexpected rejection is caught and surfaced as toast
    unlockSpy.mockRejectedValueOnce(new Error("IDB failure"));
    await act(async () => {
      fireEvent.submit(input.closest("form")!);
      await Promise.resolve();
    });

    expect(screen.getByText("Couldn't unlock history — browser storage error")).toBeInTheDocument();
    expect(input.value).toBe("wrong-pass");

    // Successful unlock clears input and unlocks history
    unlockSpy.mockResolvedValueOnce(true);
    await act(async () => {
      fireEvent.submit(input.closest("form")!);
      await Promise.resolve();
    });

    expect(screen.getByText("History unlocked")).toBeInTheDocument();
    expect(screen.queryByLabelText("History passphrase")).not.toBeInTheDocument();
  });

  it("hardens protect and remove passphrase controls with busy states and error handling", async () => {
    vi.spyOn(cryptoLib, "openVault").mockResolvedValue("ready");
    vi.spyOn(cryptoLib, "isPassphraseProtected").mockReturnValue(false);
    vi.spyOn(cryptoLib, "vaultGet").mockResolvedValue([]);
    vi.spyOn(cryptoLib, "vaultSet").mockResolvedValue(undefined);

    const setDeferred = createDeferred<boolean>();
    const setPassSpy = vi
      .spyOn(cryptoLib, "setPassphrase")
      .mockReturnValueOnce(setDeferred.promise);

    render(<App />);
    await act(async () => {
      await Promise.resolve();
    });

    const passInput = screen.getByLabelText("New history passphrase") as HTMLInputElement;
    const protectBtn = screen.getByRole("button", { name: /protect/i });

    fireEvent.change(passInput, { target: { value: "strong-passphrase" } });
    fireEvent.submit(passInput.closest("form")!);

    expect(passInput).toBeDisabled();
    expect(protectBtn).toBeDisabled();
    expect(protectBtn).toHaveTextContent(/protecting/i);

    // Rejection is caught cleanly
    await act(async () => {
      setDeferred.reject(new Error("Crypto failure"));
      await Promise.resolve();
    });

    expect(screen.getByText("Couldn't protect history — try again")).toBeInTheDocument();
    expect(passInput).not.toBeDisabled();

    // Now succeed setting passphrase
    setPassSpy.mockResolvedValueOnce(true);
    await act(async () => {
      fireEvent.submit(passInput.closest("form")!);
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.getByText(/History protected/i)).toBeInTheDocument();

    // Test remove passphrase busy state and error handling
    const removeDeferred = createDeferred<void>();
    vi.spyOn(cryptoLib, "removePassphrase").mockReturnValueOnce(removeDeferred.promise);

    const removeBtn = screen.getByRole("button", { name: /remove passphrase/i });
    fireEvent.click(removeBtn);

    expect(removeBtn).toBeDisabled();
    expect(removeBtn).toHaveTextContent(/removing/i);

    await act(async () => {
      removeDeferred.reject(new Error("Remove failure"));
      await Promise.resolve();
    });

    expect(screen.getByText("Couldn't remove passphrase — try again")).toBeInTheDocument();
    expect(removeBtn).not.toBeDisabled();
  });
});

