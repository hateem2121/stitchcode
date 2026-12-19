import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { openVault, vaultSet, __resetVaultForTests } from "./lib/crypto";
import { DEFAULT_FORMS } from "./lib/payloads";
import { DEFAULT_STYLE } from "./lib/style";
import { SITE_URL } from "./lib/site";
import { Decode } from "./components/ui";
import { ErrorBoundary } from "./components/ErrorBoundary";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  vi.restoreAllMocks();
});

describe("App component & progressive disclosure", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    __resetVaultForTests();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("stitchcode-vault");
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  });

  it("renders main header, navigation, and beginner Studio mode by default (Print Pro hidden)", async () => {
    render(<App />);
    await act(async () => {});

    expect(screen.getByText("QR code studio")).toBeInTheDocument();
    expect(screen.getByText("no signup")).toBeInTheDocument();
    expect(screen.getByText("works offline")).toBeInTheDocument();

    // 7 everyday tabs visible
    for (const label of ["Link", "Text", "Wi-Fi", "Card", "Email", "Message", "Phone"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    // Print Pro controls hidden in default Studio mode
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Batch CSV/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Frame & caption/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ink spread/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Save PDF/i)).not.toBeInTheDocument();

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

  it("unlocks Print Pro controls, persists preference, and resets cleanly back to Studio", async () => {
    render(<App />);
    await act(async () => {});

    // Switch to Print Pro
    fireEvent.click(screen.getByRole("radio", { name: /Print Pro/i }));
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("pro");
    expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Batch CSV/i })).toBeInTheDocument();
    expect(screen.getByText(/Frame & caption/i)).toBeInTheDocument();
    expect(screen.getByText(/Ink spread/i)).toBeInTheDocument();
    expect(screen.getByText(/Save PDF/i)).toBeInTheDocument();

    // Enter Batch CSV view, then toggle back to Studio — resets cleanly to Single + Link
    fireEvent.click(screen.getByRole("radio", { name: /Batch CSV/i }));
    expect(screen.getByText(/Load 3-row demo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^Studio$/i }));
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("studio");
    expect(screen.queryByText(/Load 3-row demo/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
  });

  it("auto-activates Print Pro when restoring a saved GS1 or framed build from history", async () => {
    await openVault();
    await vaultSet("history", [
      {
        id: "hist-gs1",
        ts: Date.now() - 5000,
        type: "gs1",
        forms: {
          ...DEFAULT_FORMS,
          gs1: {
            domain: "id.example.com",
            gtin: "9506000134352",
            cpv: "",
            lot: "LOT1",
            serial: "",
            expiry: "",
          },
        },
        style: { ...DEFAULT_STYLE, frameStyle: "bottom", frameText: "HANGTAG" },
        payload: "https://id.example.com/01/09506000134352/10/LOT1",
      },
    ]);

    render(<App />);
    const restoreBtn = await screen.findByTitle("Restore this build");
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();

    fireEvent.click(restoreBtn);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("pro");
  });

  it("restores a stripped legacy v1.3.0 history build missing v1.4 fields without crashing or switching to Print Pro", async () => {
    await openVault();
    const { gs1: _omitGs1, ...legacyForms } = DEFAULT_FORMS;
    void _omitGs1;
    const {
      transparentBg: _a,
      frameStyle: _b,
      frameText: _c,
      dotGain: _d,
      pdfWidthMm: _e,
      pdfCropMarks: _f,
      ...legacyStyle
    } = DEFAULT_STYLE;
    void [_a, _b, _c, _d, _e, _f];

    await vaultSet("history", [
      {
        id: "hist-legacy-130",
        ts: Date.now() - 8000,
        type: "url",
        forms: { ...legacyForms, url: "https://legacy.example.com" },
        style: legacyStyle,
        payload: "https://legacy.example.com",
      },
    ]);

    render(<App />);
    const restoreBtn = await screen.findByTitle("Restore this build");
    fireEvent.click(restoreBtn);

    await waitFor(() => {
      expect(screen.getByPlaceholderText("your-site.com")).toHaveValue("https://legacy.example.com");
    });
    expect(screen.queryByRole("tab", { name: /GS1/i })).not.toBeInTheDocument();
  });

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
    const removeEventListener = vi.fn((_event: string, cb: EventListenerOrEventListenerObject) => {
      if (typeof cb === "function") listeners.delete(cb as (e: MediaQueryListEvent) => void);
    });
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
      removeEventListener,
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    let ioCallback: IntersectionObserverCallback | null = null;
    const originalIO = window.IntersectionObserver;
    window.IntersectionObserver = class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;

    try {
      const { container, unmount } = render(<Decode text="Pick, style, print." />);
      const span = container.querySelector("span.decode-text");
      expect(span).not.toBeNull();
      expect(span?.textContent).toBe("Pick, style, print.");
      expect(span?.querySelector(".sr-only")).toBeNull();
      expect(span?.querySelector('[aria-hidden="true"]')).toBeNull();
      expect(span).not.toHaveAttribute("data-decode");
      expect(listeners.size).toBe(1);

      act(() => {
        ioCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      });

      expect(span).toHaveAttribute("data-decode");
      expect(span?.getAttribute("data-decode")).not.toBe("Pick, style, print.");
      expect(span?.textContent).toBe("Pick, style, print.");

      act(() => {
        matches = true;
        listeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
      });

      expect(span).not.toHaveAttribute("data-decode");
      expect(span?.textContent).toBe("Pick, style, print.");

      unmount();
      expect(removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));
      expect(listeners.size).toBe(0);
    } finally {
      window.IntersectionObserver = originalIO;
    }
  });

  it("renders hero h1 immediately without reveal hiding and keeps every h2 at exact textContent", async () => {
    const { container } = render(<App />);
    await act(async () => {});

    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.closest(".reveal")).toBeNull();
    expect(h1.closest(".reveal-pending")).toBeNull();
    expect(window.getComputedStyle(h1).opacity).not.toBe("0");

    const h2Texts = Array.from(container.querySelectorAll("h2")).map((el) =>
      el.textContent?.trim(),
    );
    expect(h2Texts).toContain("Pick, style, print.");
    expect(h2Texts).toContain("What's inside a code?");
    expect(h2Texts).toContain("Before you ask the internet.");
    for (const text of h2Texts) {
      expect(text).not.toMatch(/[█▓▒░▚▞▟]/);
    }
  }, 15_000);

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

  it("gates scrollIntoView on prefers-reduced-motion and updates live on media query toggle", async () => {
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

    const scrollSpy = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});

    await openVault();
    await vaultSet("history", [
      {
        id: "hist-scroll",
        ts: Date.now() - 4000,
        type: "url",
        forms: { ...DEFAULT_FORMS, url: "https://scroll.example.com" },
        style: DEFAULT_STYLE,
        payload: "https://scroll.example.com",
      },
    ]);

    render(<App />);
    const restoreBtn = await screen.findByTitle("Restore this build");

    fireEvent.click(screen.getByRole("button", { name: /Open the studio/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "smooth" });

    act(() => {
      matches = true;
      listeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });

    fireEvent.click(screen.getByRole("button", { name: /Open the studio/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "auto" });

    fireEvent.click(screen.getByRole("button", { name: /See the tips/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "auto" });

    fireEvent.click(restoreBtn);
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "auto" });
  }, 15_000);

  it("suppresses hover and tap transforms under reduced motion", async () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    render(<App />);
    await act(async () => {});

    const openStudioBtn = screen.getByRole("button", { name: /Open the studio/i });
    const randomThemeBtn = screen.getByRole("button", { name: "Random theme" });
    const themeBtn = document.querySelector('header button[aria-label^="Switch to "]') as HTMLElement;
    expect(themeBtn).not.toBeNull();

    for (const btn of [openStudioBtn, randomThemeBtn, themeBtn]) {
      fireEvent.mouseEnter(btn);
      fireEvent.pointerEnter(btn);
      fireEvent.pointerDown(btn);
      expect(btn.style.transform).toBe("");
      fireEvent.pointerUp(btn);
      fireEvent.mouseLeave(btn);
    }
  }, 15_000);

  it("switches between Single code and Batch CSV without .reveal wrappers and positions loupe with translate3d", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const workspaceContainer = document.querySelector("#studio > .space-y-6");
    expect(workspaceContainer).not.toBeNull();
    expect(workspaceContainer?.querySelectorAll(".reveal").length).toBe(0);

    // Enable Print Pro and toggle Batch CSV <-> Single code
    await user.click(screen.getByRole("radio", { name: /Print Pro/i }));
    await user.click(screen.getByRole("radio", { name: /Batch CSV/i }));
    expect(screen.getByText(/Load 3-row demo/i)).toBeInTheDocument();
    expect(workspaceContainer?.querySelectorAll(".reveal").length).toBe(0);

    await user.click(screen.getByRole("radio", { name: /Single code/i }));
    expect(screen.getByPlaceholderText("your-site.com")).toBeInTheDocument();
    expect(workspaceContainer?.querySelectorAll(".reveal").length).toBe(0);

    // Magnify loupe uses translate3d instead of left/top inline offsets
    await user.click(screen.getByRole("button", { name: /Magnify QR code/i }));
    const lens = screen.getByTestId("qr-loupe-lens");
    expect(lens).toHaveClass("left-0", "top-0");
    expect(lens.style.transform).toMatch(/^translate3d\(/);
    expect(lens.style.left).toBe("");
    expect(lens.style.top).toBe("");

    const innerQr = lens.querySelector(".qr-live") as HTMLElement | null;
    expect(innerQr).not.toBeNull();
    expect(innerQr).toHaveClass("left-0", "top-0");
    expect(innerQr?.style.transform).toMatch(/^translate3d\(/);
    expect(innerQr?.style.left).toBe("");
    expect(innerQr?.style.top).toBe("");
  }, 15_000);

  it("supports style Undo, Redo, undoable Reset, and keyboard shortcuts while ignoring editable inputs", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const undoBtn = screen.getByRole("button", { name: /Undo style change/i });
    const redoBtn = screen.getByRole("button", { name: /Redo style change/i });
    const resetBtn = screen.getByRole("button", { name: /^Reset$/i });
    const classicBlackBtn = screen.getByText("Classic black").closest("button")!;
    const hotRedBtn = screen.getByText("Hot red").closest("button")!;

    // Initially at DEFAULT_STYLE: all recovery controls disabled
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();
    expect(resetBtn).toBeDisabled();
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");

    // Pick Hot red -> Undo and Reset enable, Redo stays disabled
    await user.click(hotRedBtn);
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();
    expect(resetBtn).toBeEnabled();

    // Click Undo -> returns to Classic black, Redo enables
    await user.click(undoBtn);
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeEnabled();
    expect(resetBtn).toBeDisabled();

    // Click Redo -> returns to Hot red
    await user.click(redoBtn);
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();
    expect(resetBtn).toBeEnabled();

    // Click Reset -> returns to defaults, and Reset itself is undoable
    await user.click(resetBtn);
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");
    expect(resetBtn).toBeDisabled();
    expect(undoBtn).toBeEnabled();

    await user.click(undoBtn);
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");

    // Blur to document.body and test keyboard shortcuts: Ctrl+Z, Ctrl+Shift+Z, Cmd+Z, Ctrl+Y
    (document.activeElement as HTMLElement | null)?.blur?.();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "z", metaKey: true });
    expect(classicBlackBtn).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");

    // Focus inside an <input> must NOT intercept Ctrl/Cmd+Z for style undo
    const urlInput = screen.getByPlaceholderText("your-site.com");
    urlInput.focus();
    fireEvent.keyDown(urlInput, { key: "z", ctrlKey: true, bubbles: true });
    fireEvent.keyDown(urlInput, { key: "z", metaKey: true, bubbles: true });
    expect(hotRedBtn).toHaveAttribute("aria-pressed", "true");
  }, 20_000);

  it("resets logo sliders atomically when removing a logo and lets Undo restore them", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const undoBtn = screen.getByRole("button", { name: /Undo style change/i });
    const resetBtn = screen.getByRole("button", { name: /^Reset$/i });

    // Add sample logo and tweak logo sliders & options
    await user.click(screen.getByRole("button", { name: /Try a sample/i }));
    await user.click(screen.getByRole("button", { name: "75%" }));
    await user.click(screen.getByRole("radio", { name: "Sharp" }));
    fireEvent.change(screen.getByLabelText("How dark"), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText("Brightness"), { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText("Pop"), { target: { value: "180" } });
    fireEvent.change(screen.getByLabelText("Fade"), { target: { value: "50" } });

    expect(screen.getByLabelText("How dark")).toHaveValue("70");
    expect(screen.getByLabelText("Brightness")).toHaveValue("200");
    expect(screen.getByLabelText("Pop")).toHaveValue("180");
    expect(screen.getByLabelText("Fade")).toHaveValue("50");
    expect(resetBtn).toBeEnabled();

    // Remove logo -> atomically resets logo AND all logo adjustment fields back to defaults
    await user.click(screen.getByRole("button", { name: /Remove/i }));
    expect(screen.queryByLabelText("How dark")).not.toBeInTheDocument();
    expect(resetBtn).toBeDisabled();

    // Undo after Remove restores both the logo and its custom slider values in one step
    await user.click(undoBtn);
    expect(screen.getByLabelText("How dark")).toHaveValue("70");
    expect(screen.getByLabelText("Brightness")).toHaveValue("200");
    expect(screen.getByLabelText("Pop")).toHaveValue("180");
    expect(screen.getByLabelText("Fade")).toHaveValue("50");
    expect(screen.getByRole("button", { name: "75%" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("radio", { name: "Sharp" })).toHaveAttribute("aria-checked", "true");

    // Removing again and re-adding a fresh sample logo starts with clean default sliders
    await user.click(screen.getByRole("button", { name: /Remove/i }));
    await user.click(screen.getByRole("button", { name: /Try a sample/i }));
    expect(screen.getByLabelText("How dark")).toHaveValue("50");
    expect(screen.getByLabelText("Brightness")).toHaveValue("150");
    expect(screen.getByLabelText("Pop")).toHaveValue("120");
    expect(screen.getByLabelText("Fade")).toHaveValue("25");
    expect(screen.getByRole("radio", { name: "Photo" })).toHaveAttribute("aria-checked", "true");
  }, 20_000);
});
