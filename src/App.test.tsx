import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { openVault, setPassphrase, vaultSet, __resetVaultForTests } from "./lib/crypto";
import { saveTemplates, loadTemplates } from "./lib/templates";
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

  it("saves, applies, renames, updates, and deletes brand templates without overwriting form inputs", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    // Pick a custom colour preset ("Deep blue") and save it as a template
    await user.click(screen.getByRole("button", { name: /Deep blue/i }));
    await user.click(screen.getByRole("button", { name: /Save style/i }));
    const nameInput = screen.getByLabelText("Template name");
    await user.type(nameInput, "Run Apparel Tag");
    await user.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(screen.getByTitle("Apply Run Apparel Tag")).toBeInTheDocument();
    });

    // Change the URL and colours to something else
    const urlInput = screen.getByPlaceholderText("your-site.com");
    await user.clear(urlInput);
    await user.type(urlInput, "https://example.com/new-campaign");
    await user.click(screen.getByRole("button", { name: /Hot red/i }));
    expect(screen.getByRole("button", { name: /Hot red/i })).toHaveAttribute("aria-pressed", "true");

    // Apply saved template — updates colours but preserves the typed URL
    await user.click(screen.getByTitle("Apply Run Apparel Tag"));
    expect(urlInput).toHaveValue("https://example.com/new-campaign");
    expect(screen.getByRole("button", { name: /Deep blue/i })).toHaveAttribute("aria-pressed", "true");

    // Rename template and verify persistence in vault
    await user.click(screen.getByLabelText("Edit Run Apparel Tag"));
    const renameInput = screen.getByLabelText("Rename Run Apparel Tag");
    await user.clear(renameInput);
    await user.type(renameInput, "Run Hangtag v2");
    await user.click(screen.getByRole("button", { name: /^Rename$/i }));

    await waitFor(() => {
      expect(screen.getByTitle("Apply Run Hangtag v2")).toBeInTheDocument();
    });
    const afterRename = await loadTemplates();
    expect(afterRename.map((t) => t.name)).toEqual(["Run Hangtag v2"]);

    // Update template with current style (switch to Forest green first)
    await user.click(screen.getByRole("button", { name: /Forest green/i }));
    await user.click(screen.getByLabelText("Edit Run Hangtag v2"));
    await user.click(screen.getByRole("button", { name: /Update with current style/i }));
    await waitFor(async () => {
      const updated = await loadTemplates();
      expect(updated[0].style.fg).toBe("#132a22");
    });

    // Delete template and verify removal from vault
    await user.click(screen.getByLabelText("Delete Run Hangtag v2"));
    await waitFor(() => {
      expect(screen.queryByTitle("Apply Run Hangtag v2")).not.toBeInTheDocument();
    });
    expect(await loadTemplates()).toEqual([]);
  }, 25_000);

  it("auto-enables Print Pro when applying a template with frame or dotGain and works in Batch CSV mode", async () => {
    await openVault();
    await saveTemplates([
      {
        id: "tpl-pro",
        name: "Apparel Hangtag",
        ts: Date.now() - 2000,
        style: {
          ...DEFAULT_STYLE,
          fg: "#16336f",
          bg: "#eef2fb",
          frameStyle: "bottom",
          frameText: "SCAN TAG",
          dotGain: 0.05,
        },
      },
      {
        id: "tpl-forest",
        name: "Organic Cotton",
        ts: Date.now() - 1000,
        style: {
          ...DEFAULT_STYLE,
          fg: "#132a22",
          bg: "#eaf6ee",
        },
      },
    ]);

    const user = userEvent.setup();
    render(<App />);

    const proChip = await screen.findByTitle("Apply Apparel Hangtag");
    expect(screen.queryByText(/Frame & caption/i)).not.toBeInTheDocument();

    // Applying framed template auto-switches to Print Pro
    await user.click(proChip);
    await waitFor(() => {
      expect(screen.getByText(/Frame & caption/i)).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("stitchcode:mode")).toBe("pro");

    // Switch to Batch CSV, load demo rows, and apply another saved template without leaving Batch mode
    await user.click(screen.getByRole("radio", { name: /Batch CSV/i }));
    await user.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(screen.getByText(/3 rows/i)).toBeInTheDocument();

    await user.click(screen.getByTitle("Apply Organic Cotton"));
    expect(screen.getByRole("radio", { name: /Batch CSV/i })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/3 rows/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Forest green/i })).toHaveAttribute("aria-pressed", "true");
  }, 25_000);

  it("applies style only from a Recent builds card without overwriting the active payload", async () => {
    await openVault();
    await vaultSet("history", [
      {
        id: "hist-style-only",
        ts: Date.now() - 3000,
        type: "url",
        forms: { ...DEFAULT_FORMS, url: "https://old-build.example.com" },
        style: { ...DEFAULT_STYLE, fg: "#c22e12", bg: "#fff6f0", dotGain: 0.04 },
        payload: "https://old-build.example.com",
      },
    ]);

    const user = userEvent.setup();
    render(<App />);

    const applyStyleBtn = await screen.findByRole("button", { name: "Apply style only" });
    const urlInput = screen.getByPlaceholderText("your-site.com");
    await user.clear(urlInput);
    await user.type(urlInput, "https://keep-my-link.example.com");

    await user.click(applyStyleBtn);

    // Payload stays intact while style + Print Pro (from dotGain > 0) apply
    expect(urlInput).toHaveValue("https://keep-my-link.example.com");
    expect(screen.getByRole("button", { name: /Hot red/i })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => {
      expect(screen.getByText(/Ink spread/i)).toBeInTheDocument();
    });
  }, 20_000);

  it("shows a locked notice in StylePanel when passphrase-protected and reveals templates after unlock", async () => {
    await openVault();
    await saveTemplates([
      {
        id: "tpl-locked",
        name: "Vault Brand",
        ts: Date.now(),
        style: { ...DEFAULT_STYLE, fg: "#073042", bg: "#dff3f2" },
      },
    ]);
    await setPassphrase("my-secret-pass");
    __resetVaultForTests();

    const user = userEvent.setup();
    render(<App />);

    expect(
      await screen.findByText(/Saved templates are locked — unlock your vault below/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save style/i })).toBeDisabled();
    expect(screen.queryByTitle("Apply Vault Brand")).not.toBeInTheDocument();

    const passInput = screen.getByLabelText("History passphrase");
    await user.type(passInput, "my-secret-pass");
    await user.click(screen.getByRole("button", { name: /^Unlock$/i }));

    expect(await screen.findByTitle("Apply Vault Brand")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save style/i })).toBeEnabled();
  }, 25_000);

  it("keeps saved brand templates intact when history exceeds HISTORY_MAX (8 builds)", async () => {
    await openVault();
    await saveTemplates([
      {
        id: "tpl-keep",
        name: "Evergreen Brand",
        ts: Date.now() - 10_000,
        style: { ...DEFAULT_STYLE, fg: "#132a22", bg: "#eaf6ee" },
      },
    ]);
    // Seed 10 builds (exceeding HISTORY_MAX = 8) directly in history vault key
    const manyBuilds = Array.from({ length: 10 }, (_, i) => ({
      id: `hist-${i}`,
      ts: Date.now() - (10 - i) * 1000,
      type: "url" as const,
      forms: { ...DEFAULT_FORMS, url: `https://example.com/${i}` },
      style: DEFAULT_STYLE,
      payload: `https://example.com/${i}`,
    }));
    await vaultSet("history", manyBuilds);

    render(<App />);
    expect(await screen.findByTitle("Apply Evergreen Brand")).toBeInTheDocument();
    const persisted = await loadTemplates();
    expect(persisted).toHaveLength(1);
    expect(persisted[0].name).toBe("Evergreen Brand");
  }, 15_000);
});
