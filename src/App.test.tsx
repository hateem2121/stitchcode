import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { openVault, vaultSet, __resetVaultForTests } from "./lib/crypto";
import * as historyMod from "./lib/history";
import { DEFAULT_FORMS } from "./lib/payloads";
import * as styleMod from "./lib/style";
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
    const restoreBtn = await screen.findByTitle("Restore this build", {}, { timeout: 5_000 });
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
    const restoreBtn = await screen.findByTitle("Restore this build", {}, { timeout: 5_000 });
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

    // Exports are immediately disabled for incomplete Wi-Fi state, while untouched preview stays calm
    expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /save svg/i })).toBeDisabled();
    expect(screen.getByTitle("Copy to clipboard")).toBeDisabled();
    expect(screen.getByTitle("Open a ready-to-print sheet")).toBeDisabled();
    expect(screen.getByText("enter details")).toBeInTheDocument();
    expect(screen.getAllByText("waiting for content").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText("Fill in the form and your code appears here instantly."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const ssidInput = screen.getByLabelText("Network name (SSID)");
    const passInput = screen.getByLabelText("Password");
    expect(ssidInput).not.toHaveAttribute("aria-invalid");

    fireEvent.blur(ssidInput);
    fireEvent.blur(passInput);

    expect(ssidInput).toHaveAttribute("aria-invalid", "true");
    expect(passInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("2 fields need fixing")).toBeInTheDocument();
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();
    expect(
      screen.getByText("Fix the highlighted fields to generate your code."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/fix errors/i);
  }, 15_000);

  it("shows calm empty state across all 7 initially empty tabs and syncs errors on interaction", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    // Enable Print Pro so GS1 tab is also available
    await user.click(screen.getByRole("radio", { name: /Print Pro/i }));

    const emptyTabs = [/text/i, /wi-fi/i, /card/i, /email/i, /message/i, /phone/i, /gs1/i];
    for (const tabName of emptyTabs) {
      await user.click(screen.getByRole("tab", { name: tabName }));
      expect(document.querySelectorAll('[aria-invalid="true"]').length).toBe(0);
      expect(screen.queryAllByRole("alert").length).toBe(0);
      expect(
        screen.getByText("Fill in the form and your code appears here instantly."),
      ).toBeInTheDocument();
      expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/waiting for content/i);
      expect(screen.getByTestId("mobile-preview-status")).toHaveClass("text-ink-muted");
      expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();
    }

    // Explicit check via "Show required fields" marks active tab fields as touched and surfaces errors
    await user.click(screen.getByRole("tab", { name: /wi-fi/i }));
    await user.click(screen.getByRole("button", { name: /show required fields/i }));
    expect(screen.getByLabelText("Network name (SSID)")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/fix errors/i);

    // Quick ideas and Surprise me! clear touched state and render a valid QR code immediately
    await user.click(screen.getByRole("button", { name: /home wi-fi/i }));
    expect(screen.queryAllByRole("alert").length).toBe(0);
    expect(screen.getByRole("button", { name: /save image/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: /surprise me!/i }));
    expect(screen.queryAllByRole("alert").length).toBe(0);
    expect(screen.getByRole("button", { name: /save image/i })).toBeEnabled();
  }, 20_000);

  it("keeps cleared Link field calm until blur and surfaces EC capacity overflow immediately", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    const urlInput = screen.getByLabelText("Your link");
    fireEvent.change(urlInput, { target: { value: "" } });

    // While active and empty, preview shows friendly empty state instead of an immediate alert
    expect(urlInput).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByText("Fill in the form and your code appears here instantly."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/waiting for content/i);
    expect(screen.getByRole("button", { name: /save image/i })).toBeDisabled();

    // Blurring marks it touched and surfaces required-field error in both panels together
    fireEvent.blur(urlInput);
    expect(urlInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/fix errors/i);

    // Exceeding EC byte capacity immediately enters error state without blur
    await user.click(screen.getByRole("tab", { name: /text/i }));
    const textInput = screen.getByLabelText("Your message");
    fireEvent.change(textInput, { target: { value: "a".repeat(3000) } });
    expect(screen.getByText("fix form errors")).toBeInTheDocument();
    expect(screen.getByText("fix errors to export")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/fix errors/i);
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
    expect(h2Texts).toContain("01 · What it says");
    expect(h2Texts).toContain("03 · Your QR code");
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
    const restoreBtn = await screen.findByTitle("Restore this build", {}, { timeout: 5_000 });

    fireEvent.click(screen.getByRole("button", { name: /See the tips/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "smooth" });

    act(() => {
      matches = true;
      listeners.forEach((cb) => cb({ matches: true } as MediaQueryListEvent));
    });

    fireEvent.click(screen.getByRole("button", { name: /See the tips/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "auto" });

    fireEvent.click(screen.getByRole("button", { name: /jump to qr preview and export/i }));
    expect(scrollSpy).toHaveBeenLastCalledWith({ behavior: "auto", block: "start" });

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

    const tipsBtn = screen.getByRole("button", { name: /See the tips/i });
    const randomThemeBtn = screen.getByRole("button", { name: "Random theme" });
    const themeBtn = document.querySelector('header button[aria-label^="Switch to "]') as HTMLElement;
    expect(themeBtn).not.toBeNull();

    for (const btn of [tipsBtn, randomThemeBtn, themeBtn]) {
      fireEvent.mouseEnter(btn);
      fireEvent.pointerEnter(btn);
      fireEvent.pointerDown(btn);
      expect(btn.style.transform).toBe("");
      fireEvent.pointerUp(btn);
      fireEvent.mouseLeave(btn);
    }
  }, 15_000);

  it("renders compact mobile preview bar with synced live status updates, checkerboard transparency, and jump-to-preview action", async () => {
    const user = userEvent.setup();
    const styleMod = await import("./lib/style");
    const decodeSpy = vi
      .spyOn(styleMod, "verifyQRCanvasDecode")
      .mockResolvedValue({ status: "pass", ms: 12 });

    render(<App />);
    await act(async () => {});

    const bar = screen.getByTestId("mobile-preview-bar");
    const status = screen.getByTestId("mobile-preview-status");
    const thumb = screen.getByTestId("mobile-preview-thumb");
    expect(bar).toBeInTheDocument();
    expect(bar.querySelector("svg")).not.toBeNull();

    // Immediately on mount while debounced decode runs, shows warning "checking..."
    expect(status).toHaveTextContent(/checking\.\.\./i);
    expect(status).toHaveClass("text-warn");

    // Once decode passes and all scan checks pass, transitions to green "ready to scan"
    await waitFor(
      () => {
        expect(status).toHaveTextContent(/ready to scan/i);
        expect(status).toHaveClass("text-ok");
      },
      { timeout: 2500 },
    );
    expect(decodeSpy).toHaveBeenCalled();

    // Enabling Transparent paper applies bg-checkerboard to the mobile thumbnail
    expect(thumb).toHaveClass("bg-white");
    expect(thumb).not.toHaveClass("bg-checkerboard");
    await user.click(screen.getByLabelText(/transparent paper/i));
    expect(thumb).toHaveClass("bg-checkerboard");
    expect(thumb).not.toHaveClass("bg-white");

    // Low-contrast white ink on white paper immediately switches to warning "check notes"
    const fgInput = screen.getByLabelText("Code colour hex value");
    fireEvent.change(fgInput, { target: { value: "#ffffff" } });
    expect(status).toHaveTextContent(/check notes/i);
    expect(status).toHaveClass("text-warn");

    // Clicking jump button scrolls smoothly to #preview
    const previewEl = document.getElementById("preview");
    expect(previewEl).not.toBeNull();
    const scrollIntoView = vi.fn();
    previewEl!.scrollIntoView = scrollIntoView;
    await user.click(screen.getByRole("button", { name: /jump to qr preview and export/i }));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    // Switching to untouched Wi-Fi shows neutral "waiting for content", then "fix errors" on blur
    await user.click(screen.getByRole("tab", { name: /wi-fi/i }));
    expect(status).toHaveTextContent(/waiting for content/i);
    expect(status).toHaveClass("text-ink-muted");
    fireEvent.blur(screen.getByLabelText("Network name (SSID)"));
    expect(status).toHaveTextContent(/fix errors/i);
    expect(status).toHaveClass("text-danger");

    // Switching to Batch CSV keeps the mobile preview bar mounted in sample-row proof mode
    await user.click(screen.getByRole("radio", { name: /Print Pro/i }));
    await user.click(screen.getByRole("radio", { name: /Batch CSV/i }));
    const batchBar = screen.getByTestId("mobile-preview-bar");
    expect(batchBar).toBeInTheDocument();
    expect(batchBar).toHaveTextContent(/Sample row preview/i);
    expect(screen.getByRole("button", { name: /jump to live qr proof/i })).toBeInTheDocument();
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

  it("displays summarize() labels, unique aria-labels, inline rename (Enter/blur/Escape), pin sorting, Clear unpinned, and reload persistence with deduplicated logos", async () => {
    // Prevent the 1500ms default-URL autosave debounce from racing with the
    // 3 seeded history items, Clear unpinned count, or 300ms persistence flush
    // under heavy parallel test/coverage load.
    vi.spyOn(historyMod, "upsertAutosaveHistory").mockImplementation((items) => items);
    const user = userEvent.setup();
    const sharedLogo = "data:image/png;base64," + "R".repeat(512);
    await openVault();
    await vaultSet("history", {
      v: 2,
      logos: { deadbeef: sharedLogo },
      items: [
        {
          id: "h-url",
          ts: Date.now() - 10_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://acme.coffee/menu" },
          style: { ...DEFAULT_STYLE, logoRef: "deadbeef" },
          payload: "https://acme.coffee/menu",
        },
        {
          id: "h-wifi",
          ts: Date.now() - 20_000,
          type: "wifi",
          forms: {
            ...DEFAULT_FORMS,
            wifi: { ssid: "Acme Guest Wi-Fi", password: "secret", enc: "WPA", hidden: false },
          },
          style: { ...DEFAULT_STYLE, logoRef: "deadbeef" },
          payload: "WIFI:T:WPA;S:Acme Guest Wi-Fi;P:secret;;",
        },
        {
          id: "h-vcard",
          ts: Date.now() - 30_000,
          type: "vcard",
          forms: {
            ...DEFAULT_FORMS,
            vcard: { ...DEFAULT_FORMS.vcard, firstName: "Alex", lastName: "Rivera" },
          },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "BEGIN:VCARD\nVERSION:3.0\nN:Rivera;Alex;;;\nFN:Alex Rivera\nEND:VCARD",
        },
      ],
    });

    const { unmount } = render(<App />);

    // Default summaries appear on every card
    expect(
      await screen.findByText("https://acme.coffee/menu", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Acme Guest Wi-Fi")).toBeInTheDocument();
    expect(screen.getByText("Alex Rivera")).toBeInTheDocument();

    // Every restore, pin, rename, and delete button has a distinct accessible name
    const restoreButtons = screen.getAllByRole("button", { name: /^Restore / });
    const pinButtons = screen.getAllByRole("button", { name: /^Pin / });
    const renameButtons = screen.getAllByRole("button", { name: /^Rename / });
    const deleteButtons = screen.getAllByRole("button", { name: /^Delete / });
    for (const group of [restoreButtons, pinButtons, renameButtons, deleteButtons]) {
      expect(group).toHaveLength(3);
      const labels = group.map((el) => el.getAttribute("aria-label"));
      expect(new Set(labels).size).toBe(3);
    }

    // Inline rename with Escape cancels without saving and restores focus to Rename button
    await user.click(screen.getByRole("button", { name: "Rename https://acme.coffee/menu (URL)" }));
    const escapeInput = screen.getByRole("textbox", {
      name: "Edit name for https://acme.coffee/menu (URL)",
    });
    await user.clear(escapeInput);
    await user.type(escapeInput, "Cancelled Name{Escape}");
    expect(screen.getByText("https://acme.coffee/menu")).toBeInTheDocument();
    expect(screen.queryByText("Cancelled Name")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByLabelText("Rename https://acme.coffee/menu (URL)"),
    );

    // Inline rename with Enter commits immediately and restores focus to Rename button
    await user.click(screen.getByLabelText("Rename https://acme.coffee/menu (URL)"));
    const renameInput = screen.getByLabelText("Edit name for https://acme.coffee/menu (URL)");
    await user.clear(renameInput);
    await user.type(renameInput, "Table Menu QR{Enter}");
    expect(screen.getByText("Table Menu QR")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText("Rename Table Menu QR (URL)"));

    // Pin the older Wi-Fi card — it sorts ahead of unpinned cards
    await user.click(screen.getByRole("button", { name: "Pin Acme Guest Wi-Fi (WI-FI)" }));
    expect(screen.getByText("1 pinned")).toBeInTheDocument();
    const cardsAfterPin = Array.from(document.querySelectorAll("article[data-pinned]"));
    expect(cardsAfterPin[0]).toHaveAttribute("data-pinned", "true");
    expect(cardsAfterPin[0]).toHaveTextContent("Acme Guest Wi-Fi");

    // Also pin the renamed Table Menu QR card, then Clear unpinned — Alex Rivera is removed, 2 pinned stay
    await user.click(screen.getByRole("button", { name: "Pin Table Menu QR (URL)" }));
    expect(screen.getByText("2 pinned")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Clear unpinned/i }));
    expect(screen.getByText("Table Menu QR")).toBeInTheDocument();
    expect(screen.getByText("Acme Guest Wi-Fi")).toBeInTheDocument();
    expect(screen.queryByText("Alex Rivera")).not.toBeInTheDocument();
    expect(screen.getByText(/Cleared 1 unpinned build — 2 pinned kept/i)).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByLabelText("Restore Table Menu QR (URL)"));

    // Wait for debounced persistence (300ms) to flush to IndexedDB
    await waitFor(
      async () => {
        const persisted = await historyMod.loadHistory();
        expect(persisted).toHaveLength(2);
        expect(persisted.map((item) => item.label)).toContain("Table Menu QR");
      },
      { timeout: 5_000 },
    );

    // Simulate reload: unmount and render a fresh App instance
    unmount();
    render(<App />);

    expect(
      await screen.findByText("Table Menu QR", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(screen.getByText("Acme Guest Wi-Fi")).toBeInTheDocument();
    expect(screen.getByText("2 pinned")).toBeInTheDocument();
    expect(screen.queryByText("Alex Rivera")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Unpin Table Menu QR (URL)" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Unpin Acme Guest Wi-Fi (WI-FI)" }),
    ).toHaveAttribute("aria-pressed", "true");
  }, 20_000);

  it("preserves logical focus on blur rename commit, card deletion, and Clear all", async () => {
    const user = userEvent.setup();
    await openVault();
    await vaultSet("history", {
      v: 2,
      logos: {},
      items: [
        {
          id: "f-1",
          ts: Date.now() - 10_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://first.example" },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "https://first.example",
        },
        {
          id: "f-2",
          ts: Date.now() - 20_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://second.example" },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "https://second.example",
        },
        {
          id: "f-3",
          ts: Date.now() - 30_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://third.example" },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "https://third.example",
        },
      ],
    });

    const { unmount } = render(<App />);
    expect(await screen.findByText("https://first.example")).toBeInTheDocument();

    // Blur commit saves the new name without stealing focus back to the Rename button
    await user.click(screen.getByRole("button", { name: "Rename https://first.example (URL)" }));
    const blurInput = screen.getByRole("textbox", {
      name: "Edit name for https://first.example (URL)",
    });
    await user.clear(blurInput);
    await user.type(blurInput, "Blur Renamed");
    await user.tab();
    expect(screen.getByText("Blur Renamed")).toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Delete Blur Renamed (URL)" }),
    );

    // Deleting the first card moves focus to the next card's Delete button
    await user.click(screen.getByRole("button", { name: "Delete Blur Renamed (URL)" }));
    expect(screen.queryByText("Blur Renamed")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Delete https://second.example (URL)" }),
    );

    // Deleting the last card moves focus to the previous card's Delete button
    await user.click(screen.getByRole("button", { name: "Delete https://third.example (URL)" }));
    expect(screen.queryByText("https://third.example")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Delete https://second.example (URL)" }),
    );

    // Deleting the sole remaining card moves focus to the empty-state container
    await user.click(screen.getByRole("button", { name: "Delete https://second.example (URL)" }));
    const emptyStateText = screen.getByText(/Your builds will land here/i);
    const emptyStateContainer = emptyStateText.closest("[tabindex='-1']");
    expect(emptyStateContainer).not.toBeNull();
    expect(document.activeElement).toBe(emptyStateContainer);

    // Re-seed history and verify Clear all moves focus to the empty-state container
    unmount();
    await vaultSet("history", {
      v: 2,
      logos: {},
      items: [
        {
          id: "c-1",
          ts: Date.now() - 10_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://clear-one.example" },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "https://clear-one.example",
        },
        {
          id: "c-2",
          ts: Date.now() - 20_000,
          type: "url",
          forms: { ...DEFAULT_FORMS, url: "https://clear-two.example" },
          style: { ...DEFAULT_STYLE, logoRef: null },
          payload: "https://clear-two.example",
        },
      ],
    });

    render(<App />);
    expect(await screen.findByText("https://clear-one.example")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Clear all/i }));
    const clearedEmptyContainer = screen
      .getByText(/Your builds will land here/i)
      .closest("[tabindex='-1']");
    expect(clearedEmptyContainer).not.toBeNull();
    expect(document.activeElement).toBe(clearedEmptyContainer);
  }, 20_000);

  it("resets low-contrast foreground and background colours when Fix it for me is clicked", async () => {
    vi.spyOn(styleMod, "verifyQRCanvasDecode").mockResolvedValue({ status: "fail" });

    render(<App />);
    await act(async () => {});

    const fgInput = screen.getByLabelText("Code colour hex value") as HTMLInputElement;
    const bgInput = screen.getByLabelText("Paper colour hex value") as HTMLInputElement;

    // Set a low-contrast dark-on-light pair (#d4d4d4 on #ffffff has contrast ~1.49:1 < 4.5)
    fireEvent.change(fgInput, { target: { value: "#d4d4d4" } });
    expect(fgInput.value).toBe("#d4d4d4");

    const fixBtn = await screen.findByRole("button", { name: /Fix it for me/i }, { timeout: 3000 });
    fireEvent.click(fixBtn);

    await waitFor(() => {
      expect(fgInput.value).toBe("#1c1c1a");
      expect(bgInput.value).toBe("#ffffff");
    });
  }, 15_000);

  it("mounts sticky live proof and mobile bar in Print Pro Batch CSV mode, switches sample rows, applies caption overrides, and surfaces row errors", async () => {
    const user = userEvent.setup();
    render(<App />);
    await act(async () => {});

    // Enter Print Pro -> Batch CSV
    await user.click(screen.getByRole("radio", { name: /Print Pro/i }));
    await user.click(screen.getByRole("radio", { name: /Batch CSV/i }));

    // Empty CSV falls back cleanly to a sample placeholder QR preview
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent(/Sample preview/i);
    expect(screen.getByTestId("mobile-preview-bar")).toHaveTextContent(/Sample row preview/i);
    expect(screen.getByTestId("preview-batch-footer")).toBeInTheDocument();
    expect(screen.queryByTestId("preview-export-dock")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Live QR code preview on white paper/i })).toBeInTheDocument();

    // Load 3-row demo: previews Row 1 automatically with its caption override
    await user.click(screen.getByRole("button", { name: /Load 3-row demo/i }));
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 1 of 3 · TEE-BLK-S");
    expect(screen.getByTestId("batch-row-caption")).toHaveTextContent("SCAN FOR CARE");
    expect(screen.getByTestId("mobile-preview-bar")).toHaveTextContent("Row 1 of 3 · TEE-BLK-S");

    // Enable Bottom frame in StylePanel and verify row caption renders live in the QR SVG
    await user.click(screen.getByRole("radio", { name: "Bottom" }));
    const qrPreview = screen.getByRole("img", { name: /Live QR code preview on white paper/i });
    expect(qrPreview.innerHTML).toContain("SCAN FOR CARE");

    // Step to Row 2 and Row 3: caption override and payload update live
    await user.click(screen.getByRole("button", { name: "Next sample row" }));
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 2 of 3 · TEE-BLK-M");
    expect(qrPreview).toHaveAttribute(
      "aria-label",
      expect.stringContaining("https://example.com/tag/TEE-BLK-M"),
    );

    await user.click(screen.getByRole("button", { name: "Next sample row" }));
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 3 of 3 · HOODIE-OLV-L");
    expect(screen.getByTestId("batch-row-caption")).toHaveTextContent("AUTHENTICITY");
    expect(qrPreview.innerHTML).toContain("AUTHENTICITY");

    // Load GS1 hangtag demo: resets to Row 1 and encodes GS1 Digital Link URI
    await user.click(screen.getByRole("button", { name: /GS1 hangtag demo/i }));
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 1 of 3 · SN0001");
    expect(qrPreview).toHaveAttribute(
      "aria-label",
      expect.stringContaining("https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN0001"),
    );

    // Inject an invalid GS1 row (impossible date) and step to it — preview surfaces the row error cleanly
    const csvWithBadRow = [
      "gtin,variant,lot,serial,expiry,caption",
      "9506000134352,AW26,LOT42,SN0001,2028-02-29,SCAN HANGTAG",
      "9506000134352,AW26,LOT42,SN0002,2027-02-30,SCAN HANGTAG",
    ].join("\n");
    fireEvent.change(screen.getByLabelText(/CSV or TSV batch input/i), {
      target: { value: csvWithBadRow },
    });
    await user.click(screen.getByRole("button", { name: "Next sample row" }));
    expect(screen.getByTestId("batch-row-indicator")).toHaveTextContent("Row 2 of 2 · SN0002");
    expect(screen.getByText(/Fix row 2 \(SN0002\) to generate this code/i)).toBeInTheDocument();
    expect(screen.getByText(/valid calendar date/i)).toBeInTheDocument();
    expect(screen.getByTestId("mobile-preview-status")).toHaveTextContent(/fix errors/i);
  }, 20_000);
});
