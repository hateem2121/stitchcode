import { useEffect, useMemo, useRef, useState } from "react";
import { motion, MotionConfig, animate } from "motion/react";
import { QrCode, WifiOff, History, Trash2, RotateCcw, ArrowDown, ScanLine, Shuffle, Lock } from "lucide-react";
import DOMPurify from "dompurify";
DOMPurify.sanitize(""); // Initialize DOMPurify with window context
import {
  THEMES,
  applyTheme,
  getInitialTheme,
  persistTheme,
  type ThemeId,
} from "./lib/themes";
import type { QRType, FormState } from "./lib/payloads";
import { DEFAULT_FORMS, buildPayload, summarize, validate } from "./lib/payloads";
import { createMatrix, downloadBlob, type QRMatrix, luminance } from "./lib/qr";
import { detectCsvHeader, parseCsv } from "./lib/csv";
import {
  autoMapColumns,
  exportBulkZip,
  rowsFromCsv,
  rowsFromPastedList,
  updateRowPrimaryValue,
  validateBulkRows,
  type BulkColumnMap,
  type BulkExportFormat,
  type BulkExportProgress,
  type BulkFieldKey,
  type BulkInputSource,
  type BulkRowRaw,
} from "./lib/bulk";
import { SAMPLE_LOGO_URL } from "./lib/sample";
import { SITE_URL, siteUrl } from "./lib/site";
import { ToastProvider, Reveal, Pill, Tele, Tip, Decode, useToast } from "./components/ui";
import { ContentForms } from "./components/ContentForms";
import { StylePanel } from "./components/StylePanel";
import { DEFAULT_STYLE, renderStyledSVG, type StyleState } from "./lib/style";
import { PreviewPanel } from "./components/PreviewPanel";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useLogoGrid } from "./lib/useLogoGrid";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";
import { Anatomy, Checklist, FAQ } from "./components/Sections";
import {
  openVault,
  unlockVault,
  setPassphrase,
  removePassphrase,
  isPassphraseProtected,
  vaultGet,
  vaultSet,
  PASSPHRASE_MIN,
} from "./lib/crypto";

/* ------------------------------------------------------------------ */
/* History persistence                                                 */
/* ------------------------------------------------------------------ */
interface HistoryItem {
  id: string;
  ts: number;
  type: QRType;
  forms: FormState;
  style: StyleState;
  payload: string;
}
const HISTORY_VAULT_KEY = "history";
/** Kept small on purpose: history stores full style (including the logo data
 *  URL) and encrypted blobs must fit the localStorage quota. */
const HISTORY_MAX = 8;

/** Identity of a build for autosave dedupe — includes a logo fingerprint
 *  (length + head/tail) so swapping the picture with identical settings still
 *  saves, without stringifying a multi-megabyte data URL on every keystroke. */
function historySignature(item: Pick<HistoryItem, "payload" | "style">): string {
  const { logo, ...rest } = item.style;
  const logoSig = logo ? `${logo.length}:${logo.slice(0, 64)}:${logo.slice(-32)}` : "";
  return JSON.stringify({ p: item.payload, s: rest, logo: logoSig });
}

function newHistoryId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function timeAgo(ts: number): string {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/**
 * Renders a saved build exactly as it was made — including the merged logo —
 * by re-rasterising the stored mark. Keeps thumbnails faithful to the studio.
 */
function HistoryThumb({ item }: { item: HistoryItem }) {
  const [thumb, setThumb] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const svg = await renderStyledSVG(item.payload, { ...item.style, margin: 2 }, 96);
        if (live) setThumb(svg);
      } catch {
        if (live) setThumb("");
      }
    })();
    return () => {
      live = false;
    };
  }, [item]);
  // Sanitize SVG output with DOMPurify for defense-in-depth
  const sanitizedThumb = DOMPurify.sanitize(thumb, { USE_PROFILES: { svg: true, svgFilters: true } });
  return <div className="qr-live" dangerouslySetInnerHTML={{ __html: sanitizedThumb }} />;
}

/**
 * Loads history from the encrypted vault (IndexedDB). Legacy localStorage
 * formats are adopted by openVault()'s migration pass before this runs.
 */
async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const stored = await vaultGet<HistoryItem[]>(HISTORY_VAULT_KEY);
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (x): x is HistoryItem =>
        !!x &&
        typeof x === "object" &&
        typeof x.id === "string" &&
        typeof x.ts === "number" &&
        typeof x.type === "string" &&
        typeof x.payload === "string" &&
        !!x.style &&
        typeof x.style === "object" &&
        !!x.forms &&
        typeof x.forms === "object",
    );
  } catch {
    return [];
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme);

  const switchTheme = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    persistTheme(id);
  };

  return (
    <ToastProvider>
      <MotionConfig reducedMotion="user">
      <div className="app-shell relative min-h-screen bg-bg text-ink">
        {/* ambient layers */}
        <div className="bg-blueprint pointer-events-none fixed inset-0 z-0" aria-hidden />
        <div className="bg-noise pointer-events-none fixed inset-0 z-0 opacity-60" aria-hidden />
        <div
          className="pointer-events-none fixed -top-40 left-1/2 z-0 h-[560px] w-[900px] -translate-x-1/2 rounded-full opacity-[0.16] blur-[110px]"
          style={{ background: "var(--t-accent)" }}
          aria-hidden
        />

        <div className="relative z-10">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:inline-flex focus:min-h-[32px] focus:items-center focus:rounded-full focus:border-[1.5px] focus:border-ink focus:bg-ink focus:px-3.5 focus:py-1.5 focus:font-mono focus:text-[11px] focus:font-bold focus:tracking-wide focus:text-bg focus:shadow-brutal-accent focus:outline-none"
          >
            Skip to main content
          </a>
          <Header theme={theme} onTheme={switchTheme} />
          <main id="main-content" tabIndex={-1} className="focus:outline-none">
            <Opener />
            <ErrorBoundary>
              <Workbench />
            </ErrorBoundary>
            <Checklist />
            <Anatomy />
            <FAQ />
          </main>
          <Footer />
        </div>
      </div>
      </MotionConfig>
    </ToastProvider>
  );
}

/* ------------------------------------------------------------------ */
/* Header with quick-theme selector                                    */
/* ------------------------------------------------------------------ */
function Header({ theme, onTheme }: { theme: ThemeId; onTheme: (t: ThemeId) => void }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = document.documentElement;
        const max = h.scrollHeight - h.clientHeight;
        setProgress(max > 0 ? h.scrollTop / max : 0);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return (
    <header className="relative sticky top-0 z-50 border-b-[1.5px] border-ink bg-bg/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <a href="#top" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border-[1.5px] border-ink bg-ink text-bg shadow-brutal-accent">
            <QrCode size={19} />
          </span>
          <span className="leading-none">
            <span className="block font-display text-[16px] font-black tracking-tight">
              RUN <span className="text-accent2">STITCH</span>CODE
            </span>
            <span className="block font-mono text-[8.5px] font-bold uppercase tracking-[0.28em] text-ink-muted">
              qr code studio
            </span>
          </span>
        </a>

        <nav aria-label="Primary" className="hidden items-center gap-1.5 md:flex">
          {[
            ["Make a code", "#studio"],
            ["Inside a code", "#anatomy"],
            ["Tips", "#checklist"],
            ["Questions", "#faq"],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="inline-flex min-h-[36px] items-center rounded-md px-3 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-ink-dim transition-colors hover:text-accent2"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Tele tone="ok" className="max-sm:hidden">
            <WifiOff size={11} /> 100% offline
          </Tele>
          <div className="flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface p-1 shadow-brutal-sm">
            {THEMES.map((t) => (
              <Tip key={t.id} text={`${t.name} · ${t.tag}`}>
                <motion.button
                  type="button"
                  aria-label={`Switch to ${t.name} theme`}
                  aria-pressed={theme === t.id}
                  onClick={() => onTheme(t.id)}
                  whileHover={{ scale: 1.12 }}
                  whileTap={{ scale: 0.9 }}
                  transition={{ type: "spring", stiffness: 500, damping: 24 }}
                  className={`relative h-6 w-6 overflow-hidden rounded-full border-[1.5px] ${
                    theme === t.id ? "border-ink ring-2 ring-accent ring-offset-1 ring-offset-bg" : "border-ink/40"
                  }`}
                  style={{
                    background: `linear-gradient(135deg, ${t.bg} 0 50%, ${t.accent} 50% 100%)`,
                  }}
                >
                  {theme === t.id && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.ink }} />
                    </span>
                  )}
                </motion.button>
              </Tip>
            ))}
            <Tip text="Surprise me with a theme">
              <motion.button
                type="button"
                aria-label="Random theme"
                onClick={() => {
                  const others = THEMES.filter((t) => t.id !== theme);
                  onTheme(others[Math.floor(Math.random() * others.length)].id);
                }}
                whileHover={{ scale: 1.12, rotate: 12 }}
                whileTap={{ scale: 0.9, rotate: -12 }}
                transition={{ type: "spring", stiffness: 500, damping: 24 }}
                className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-ink/40 text-ink-dim hover:border-ink hover:text-ink"
              >
                <Shuffle size={11} aria-hidden="true" />
              </motion.button>
            </Tip>
          </div>
        </div>
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-[-1.5px] h-[2.5px] origin-left bg-accent2"
        style={{ transform: `scaleX(${progress})` }}
      />
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Opener — characteristic of the subject                              */
/* ------------------------------------------------------------------ */
function Stat({ n, label, delay }: { n: number; label: string; delay: number }) {
  const reduced = usePrefersReducedMotion();
  const [v, setV] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const controls = animate(0, n, {
      duration: 0.8,
      delay,
      ease: "easeOut",
      onUpdate: (x) => setV(Math.round(x)),
    });
    return () => controls.stop();
  }, [n, delay, reduced]);
  return (
    <div className="rounded-[12px] border-[1.5px] border-ink bg-surface px-4 py-3 shadow-brutal-sm">
      <span className="block font-display text-[26px] font-black leading-none text-accent2">
        {reduced ? n : v}
      </span>
      <span className="mt-1 block font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-ink-muted">
        {label}
      </span>
    </div>
  );
}

/*
 * Opener specimens — rendered through the same pipeline as the studio so the
 * hero shows the actual signature effect: a stitched two-colour weave.
 */
const SPECIMEN_PRESETS = [
  { id: "plain", label: "Plain", payload: SITE_URL, scale: 0, on: false },
  { id: "woven", label: "Woven", payload: SITE_URL, scale: 0.5, on: true },
  { id: "full", label: "Full", payload: SITE_URL, scale: 1, on: true },
];

/**
 * Renders a specimen through the real pipeline — optionally with the bundled
 * mark stitched in — so the opener demonstrates the product's signature look.
 */
function useStitchedSVG(payload: string, scale: number, stitched: boolean, px = 420): string {
  const [svg, setSvg] = useState("");
  // Reset during render (not in the effect) when any input changes, so the
  // stale specimen never flashes while the new one rasterises.
  const key = `${payload}|${scale}|${stitched}|${px}`;
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setSvg("");
  }
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const style: StyleState = {
          ...DEFAULT_STYLE,
          ec: "H",
          logo: stitched ? SAMPLE_LOGO_URL : null,
          logoScale: scale,
          logoBrightness: 1.6,
          logoFade: 0.15,
        };
        const rendered = await renderStyledSVG(payload, style, px, "transparent");
        if (live) setSvg(rendered);
      } catch {
        /* specimen stays empty on failure */
      }
    })();
    return () => {
      live = false;
    };
  }, [payload, scale, stitched, px]);
  return svg;
}

function Opener() {
  const [spec, setSpec] = useState<string>("woven");
  const cardRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const preset = SPECIMEN_PRESETS.find((p) => p.id === spec) ?? SPECIMEN_PRESETS[1];

  const sampleSVG = useStitchedSVG(preset.payload, preset.scale, preset.on);
  const watermarkSVG = useStitchedSVG(
    siteUrl("field-manual?batch=2026&press=offset&substrate=kraft"),
    0.8,
    true,
    560,
  );

  // Sanitize SVG outputs with DOMPurify for defense-in-depth
  const sample = DOMPurify.sanitize(sampleSVG, { USE_PROFILES: { svg: true, svgFilters: true } });
  const watermark = DOMPurify.sanitize(watermarkSVG, { USE_PROFILES: { svg: true, svgFilters: true } });

  /* tactile pointer-tilt on the specimen card — listener scoped to the card
     itself (a window-wide handler forced layout work on every mouse move,
     even on viewports where the card is hidden); the rect is cached on
     pointerenter instead of re-measured per event */
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    if (reduced) {
      card.style.transform = "";
      return;
    }
    let raf = 0;
    let r: DOMRect | null = null;
    const onEnter = () => {
      r = card.getBoundingClientRect();
    };
    const onMove = (e: PointerEvent) => {
      if (!r) r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        card.style.transform = `perspective(900px) rotateY(${(px * 9).toFixed(2)}deg) rotateX(${(
          -py * 9
        ).toFixed(2)}deg)`;
      });
    };
    const onLeave = () => {
      r = null;
      card.style.transform = "";
    };
    card.addEventListener("pointerenter", onEnter);
    card.addEventListener("pointermove", onMove);
    card.addEventListener("pointerleave", onLeave);
    return () => {
      card.removeEventListener("pointerenter", onEnter);
      card.removeEventListener("pointermove", onMove);
      card.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
      card.style.transform = "";
    };
  }, [reduced]);

  return (
    <section id="top" className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-28 -top-16 hidden w-[460px] opacity-[0.055] lg:block"
      >
        <div className="qr-live animate-drift" dangerouslySetInnerHTML={{ __html: watermark }} />
      </div>
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 sm:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:pt-20">
        <Reveal>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <Tele tone="accent">QR code studio</Tele>
            <Tele tone="ok">no signup</Tele>
            <Tele tone="ok">works offline</Tele>
          </div>
          <h1 className="font-display text-[clamp(42px,7vw,84px)] font-black leading-[0.95] tracking-[-0.025em] text-ink">
            Codes that scan
            <br />
            <span className="relative inline-block">
              <span className="relative z-10">first try,</span>
              <motion.span
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ delay: 0.45, type: "spring", stiffness: 120, damping: 20 }}
                className="absolute inset-x-0 bottom-[0.08em] z-0 h-[0.28em] origin-left bg-accent"
                style={{ transform: "skewX(-8deg)" }}
              />
            </span>
            <br />
            every time.
          </h1>
          <p className="mt-6 max-w-[440px] text-[15px] font-semibold leading-relaxed text-ink-dim">
            Stitchcode builds your QR codes right on this page — no servers, no waiting. You can
            even stitch your own picture inside the code, and it checks every single one with a
            real scanner before you print it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <Pill onClick={() => document.getElementById("studio")?.scrollIntoView({ behavior: "smooth" })}>
              Open the studio <ArrowDown size={14} />
            </Pill>
            <Pill
              variant="ghost"
              onClick={() => document.getElementById("checklist")?.scrollIntoView({ behavior: "smooth" })}
            >
              <ScanLine size={14} /> See the tips
            </Pill>
          </div>
          <div className="mt-10 grid max-w-[440px] grid-cols-3 gap-3">
            <Stat n={7} label="ways to share" delay={0.5} />
            <Stat n={5} label="paper tests" delay={0.65} />
            <Stat n={0} label="data sent out" delay={0.8} />
          </div>
        </Reveal>

        {/* floating specimen - hidden on lg to avoid layout issues */}
        <Reveal className="relative hidden xl:flex">
          <motion.div
            initial={{ opacity: 0, y: 30, rotate: -8 }}
            animate={{ opacity: 1, y: 0, rotate: -4 }}
            transition={{ type: "spring", stiffness: 90, damping: 16 }}
            className="animate-floaty relative w-[330px]"
            style={{ ["--fl-rot" as string]: "-4deg" }}
          >
            <div className="absolute -left-8 top-10 h-full w-full rounded-[16px] border-[1.5px] border-ink bg-accent2" />
            <div
              ref={cardRef}
              className="relative overflow-hidden rounded-[16px] border-[1.5px] border-ink bg-white p-7 shadow-brutal will-change-transform"
            >
              <div className="mb-4 flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-neutral-600">
                  <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-[#2e7d32]" />
                  encoding ·{" "}
                  {SPECIMEN_PRESETS.find((p) => p.id === spec)?.label.toLowerCase() ?? "link"}
                </span>
                <span className="h-2.5 w-2.5 rotate-45 bg-accent" />
              </div>
              <div
                key={spec}
                className="qr-live qr-pop"
                dangerouslySetInnerHTML={{ __html: sample }}
              />
              <div className="mt-4 flex items-center justify-center gap-1.5">
                {SPECIMEN_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSpec(p.id)}
                    aria-pressed={spec === p.id}
                    className={`min-h-[28px] rounded-full border-[1.5px] px-3 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.12em] transition-all ${
                      spec === p.id
                        ? "border-ink bg-ink text-white shadow-brutal-accent"
                        : "border-neutral-300 text-neutral-500 hover:border-ink hover:text-neutral-800"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="mt-3.5 flex items-center justify-between border-t border-dashed border-neutral-200 pt-3">
                <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] text-neutral-500">
                  clear margins
                </span>
                <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] text-neutral-500">
                  strong contrast
                </span>
              </div>
            </div>
            <div className="absolute -right-6 -top-5 rotate-6 rounded-full border-[1.5px] border-ink bg-accent px-3.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-accent-ink shadow-brutal-sm">
              scans ✓
            </div>
          </motion.div>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Workbench + history                                                 */
/* ------------------------------------------------------------------ */
function Workbench() {
  const toast = useToast();
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [type, setType] = useState<QRType>("url");
  const [forms, setForms] = useState<FormState>(DEFAULT_FORMS);
  const [style, setStyle] = useState<StyleState>(DEFAULT_STYLE);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  /* Bulk mode state — preserved across Single ↔ Bulk switches */
  const [bulkType, setBulkType] = useState<QRType>("url");
  const [bulkSource, setBulkSource] = useState<BulkInputSource>("paste");
  const [bulkPasteText, setBulkPasteText] = useState("");
  const [bulkCsvFileName, setBulkCsvFileName] = useState<string | null>(null);
  const [bulkCsvRawRows, setBulkCsvRawRows] = useState<string[][]>([]);
  const [bulkCsvHasHeader, setBulkCsvHasHeader] = useState(true);
  const [bulkColMap, setBulkColMap] = useState<BulkColumnMap>({});
  const [bulkRows, setBulkRows] = useState<BulkRowRaw[]>([]);
  const [bulkTotalInputCount, setBulkTotalInputCount] = useState(0);
  const [bulkTruncatedCount, setBulkTruncatedCount] = useState(0);
  const [activeBulkRowId, setActiveBulkRowId] = useState<string | null>(null);
  const [bulkExporting, setBulkExporting] = useState(false);
  const [bulkExportFormat, setBulkExportFormat] = useState<BulkExportFormat | null>(null);
  const [bulkProgress, setBulkProgress] = useState<BulkExportProgress | null>(null);
  const bulkAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      bulkAbortRef.current?.abort();
    };
  }, []);
  /* autosave waits for the initial load so a fresh first save can never
     clobber stored builds with a single-entry list */
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [hasPassphrase, setHasPassphrase] = useState(false);

  // Open the encrypted vault, then load history (cancellable — the promise
  // can resolve after StrictMode's unmount/remount cycle). While a
  // passphrase-protected vault is locked, loading and autosave both wait.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const status = await openVault();
      if (cancelled) return;
      setHasPassphrase(isPassphraseProtected());
      if (status === "locked") {
        setVaultLocked(true);
        return;
      }
      const items = await loadHistory();
      if (cancelled) return;
      setHistory(items);
      setHistoryLoaded(true);
    })().catch(() => {
      if (!cancelled) setHistoryLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onUnlock = async (pass: string) => {
    const ok = await unlockVault(pass);
    if (!ok) {
      toast("error", "Wrong passphrase — try again");
      return;
    }
    setVaultLocked(false);
    const items = await loadHistory();
    setHistory(items);
    setHistoryLoaded(true);
    toast("success", "History unlocked");
  };

  const [unlockInput, setUnlockInput] = useState("");
  const [passInput, setPassInput] = useState("");

  const onSetPassphrase = async () => {
    const pass = passInput.trim();
    if (pass.length < PASSPHRASE_MIN) {
      toast("error", `Passphrase needs at least ${PASSPHRASE_MIN} characters`);
      return;
    }
    const ok = await setPassphrase(pass);
    if (ok) {
      setHasPassphrase(true);
      setPassInput("");
      toast("success", "History protected — remember that passphrase, it can't be recovered");
    } else {
      toast("error", "Couldn't set the passphrase — try again");
    }
  };

  const onRemovePassphrase = async () => {
    await removePassphrase();
    setHasPassphrase(false);
    toast("info", "Passphrase removed — history is back to device-only obfuscation");
  };
  
  const saveTimer = useRef<number | null>(null);

  const payload = useMemo(() => buildPayload(type, forms), [type, forms]);

  /* blocking validation problems, checked against the SELECTED EC level so
     over-capacity payloads surface here instead of silently blanking the
     preview */
  const validationErrors = useMemo(
    () => (payload ? validate(type, forms, style.ec) : []),
    [payload, type, forms, style.ec],
  );

  const matrix: QRMatrix | null = useMemo(() => {
    if (!payload) return null;
    try {
      return createMatrix(payload, style.ec);
    } catch {
      return null; // payload over capacity for this EC level
    }
  }, [payload, style.ec]);

  /* Bulk derived CSV headers, validated rows, and active preview item */
  const bulkCsvHeaders = useMemo(() => {
    if (bulkCsvRawRows.length === 0) return [];
    const colCount = bulkCsvRawRows.reduce((max, r) => Math.max(max, r.length), 0);
    if (bulkCsvHasHeader) {
      const first = bulkCsvRawRows[0];
      return Array.from({ length: colCount }, (_, idx) => (first[idx] ?? "").trim() || `Column ${idx + 1}`);
    }
    return Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
  }, [bulkCsvRawRows, bulkCsvHasHeader]);

  const validatedBulkRows = useMemo(
    () => validateBulkRows(bulkRows, bulkType, style.ec),
    [bulkRows, bulkType, style.ec],
  );

  const activeBulkRow = useMemo(() => {
    if (validatedBulkRows.length === 0) return null;
    if (activeBulkRowId) {
      const found = validatedBulkRows.find((r) => r.id === activeBulkRowId);
      if (found) return found;
    }
    return validatedBulkRows.find((r) => r.valid && !r.skipped) ?? validatedBulkRows[0];
  }, [validatedBulkRows, activeBulkRowId]);

  const bulkActiveMatrix: QRMatrix | null = useMemo(() => {
    if (!activeBulkRow || !activeBulkRow.valid || !activeBulkRow.payload) return null;
    try {
      return createMatrix(activeBulkRow.payload, style.ec);
    } catch {
      return null;
    }
  }, [activeBulkRow, style.ec]);

  const activePayload = mode === "bulk" ? (activeBulkRow?.payload ?? "") : payload;
  const activeValidationErrors =
    mode === "bulk" ? (activeBulkRow?.errors ?? []) : validationErrors;
  const activeMatrix = mode === "bulk" ? bulkActiveMatrix : matrix;

  /* rasterise the uploaded mark into a module grid for the merge */
  const { grid: logoGrid, n: logoN, warning: logoWarning } = useLogoGrid(
    style.logo,
    activeMatrix,
    {
      scale: style.logoScale,
      threshold: style.logoThreshold,
      edge: style.logoEdge,
      bg: style.bg,
      mode: style.logoMode,
      ec: style.ec,
      brightness: style.logoBrightness,
      contrast: style.logoContrast,
      fade: style.logoFade,
    },
  );

  /* how much of the code the merged mark currently replaces */
  const mergePct =
    activeMatrix && logoN > 0
      ? Math.round(((logoN * logoN) / (activeMatrix.size * activeMatrix.size)) * 100)
      : null;

  /* autosave history (debounced). Paused while Bulk mode is active so
     stepping through batch rows does not overwrite IndexedDB history. */
  useEffect(() => {
    if (mode === "bulk" || !payload || !matrix || !historyLoaded) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const item: HistoryItem = {
        id: newHistoryId(),
        ts: Date.now(),
        type,
        forms,
        style,
        payload,
      };
      const sig = historySignature(item);
      setHistory((h) => {
        if (h[0] && historySignature(h[0]) === sig) return h;
        return [item, ...h].slice(0, HISTORY_MAX);
      });
    }, 600);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [mode, payload, matrix, type, forms, style, historyLoaded]);

  /* single persistence point: every history change (autosave, remove, clear)
     flows through here — debounced, with quota rescue */
  const persistTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!historyLoaded) return;
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(async () => {
      try {
        await vaultSet(HISTORY_VAULT_KEY, history);
      } catch {
        /* quota exceeded — keep the newest half and retry once */
        try {
          await vaultSet("history", history.slice(0, Math.ceil(HISTORY_MAX / 2)));
        } catch {
          toast("error", "Couldn't save history — browser storage is full");
        }
      }
    }, 300);
    return () => {
      if (persistTimer.current) window.clearTimeout(persistTimer.current);
    };
  }, [history, historyLoaded, toast]);

  const restore = (item: HistoryItem) => {
    setMode("single");
    setType(item.type);
    setForms(item.forms);
    /* merge with defaults so older saved items lacking new fields stay valid */
    setStyle({ ...DEFAULT_STYLE, ...item.style });
    toast("success", "Build restored from history");
    document.getElementById("studio")?.scrollIntoView({ behavior: "smooth" });
  };

  /* Bulk input & export handlers */
  const applyBulkParse = (res: { rows: BulkRowRaw[]; totalCount: number; truncatedCount: number }) => {
    setBulkRows(res.rows);
    setBulkTotalInputCount(res.totalCount);
    setBulkTruncatedCount(res.truncatedCount);
    setActiveBulkRowId(res.rows[0]?.id ?? null);
  };

  const getCsvDataRows = (rawRows: string[][], hasHeader: boolean) =>
    hasHeader ? rawRows.slice(1) : rawRows;

  const onChangeBulkType = (nextType: QRType) => {
    setBulkType(nextType);
    if (bulkSource === "paste") {
      applyBulkParse(rowsFromPastedList(bulkPasteText, nextType));
    } else if (bulkCsvRawRows.length > 0) {
      const nextMap = autoMapColumns(bulkCsvHeaders, nextType);
      setBulkColMap(nextMap);
      applyBulkParse(rowsFromCsv(getCsvDataRows(bulkCsvRawRows, bulkCsvHasHeader), nextType, nextMap));
    }
  };

  const onChangeBulkSource = (nextSource: BulkInputSource) => {
    setBulkSource(nextSource);
    if (nextSource === "paste") {
      applyBulkParse(rowsFromPastedList(bulkPasteText, bulkType));
    } else if (bulkCsvRawRows.length > 0) {
      applyBulkParse(
        rowsFromCsv(getCsvDataRows(bulkCsvRawRows, bulkCsvHasHeader), bulkType, bulkColMap),
      );
    } else {
      applyBulkParse({ rows: [], totalCount: 0, truncatedCount: 0 });
    }
  };

  const onChangeBulkPasteText = (text: string) => {
    setBulkPasteText(text);
    applyBulkParse(rowsFromPastedList(text, bulkType));
  };

  const onUploadCsvFile = (fileName: string, content: string) => {
    const parsed = parseCsv(content);
    const detected = detectCsvHeader(parsed);
    const nextMap = autoMapColumns(detected.headers, bulkType);
    setBulkCsvFileName(fileName);
    setBulkCsvRawRows(parsed);
    setBulkCsvHasHeader(detected.hasHeader);
    setBulkColMap(nextMap);
    applyBulkParse(rowsFromCsv(detected.dataRows, bulkType, nextMap));
  };

  const onToggleCsvHeader = (hasHeader: boolean) => {
    setBulkCsvHasHeader(hasHeader);
    if (bulkCsvRawRows.length === 0) return;
    const colCount = bulkCsvRawRows.reduce((max, r) => Math.max(max, r.length), 0);
    const nextHeaders = hasHeader
      ? Array.from(
          { length: colCount },
          (_, idx) => (bulkCsvRawRows[0][idx] ?? "").trim() || `Column ${idx + 1}`,
        )
      : Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
    const nextMap = autoMapColumns(nextHeaders, bulkType);
    setBulkColMap(nextMap);
    applyBulkParse(rowsFromCsv(getCsvDataRows(bulkCsvRawRows, hasHeader), bulkType, nextMap));
  };

  const onChangeColMap = (key: BulkFieldKey, colIdx: number | null) => {
    const nextMap: BulkColumnMap = { ...bulkColMap, [key]: colIdx };
    setBulkColMap(nextMap);
    if (bulkCsvRawRows.length > 0) {
      applyBulkParse(
        rowsFromCsv(getCsvDataRows(bulkCsvRawRows, bulkCsvHasHeader), bulkType, nextMap),
      );
    }
  };

  const onClearBulk = () => {
    if (bulkSource === "paste") {
      setBulkPasteText("");
    } else {
      setBulkCsvFileName(null);
      setBulkCsvRawRows([]);
      setBulkColMap({});
    }
    applyBulkParse({ rows: [], totalCount: 0, truncatedCount: 0 });
  };

  const onToggleSkipRow = (id: string) => {
    setBulkRows((prev) => prev.map((r) => (r.id === id ? { ...r, skipped: !r.skipped } : r)));
  };

  const onEditRow = (id: string, primaryValue: string, label: string) => {
    setBulkRows((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              forms: updateRowPrimaryValue(bulkType, r.forms, primaryValue),
              label: label.trim(),
            }
          : r,
      ),
    );
  };

  const bulkValidCount = validatedBulkRows.filter((r) => r.valid && !r.skipped).length;
  const bulkErrorCount = validatedBulkRows.filter((r) => !r.valid && !r.skipped).length;
  const bulkSkippedCount = validatedBulkRows.filter((r) => r.skipped).length;

  const onExportZip = async (format: BulkExportFormat) => {
    if (bulkExporting || bulkValidCount === 0) return;
    const ctrl = new AbortController();
    bulkAbortRef.current = ctrl;
    setBulkExporting(true);
    setBulkExportFormat(format);
    setBulkProgress({ completed: 0, total: bulkValidCount, phase: "rendering" });

    try {
      const result = await exportBulkZip({
        rows: validatedBulkRows,
        type: bulkType,
        style,
        format,
        signal: ctrl.signal,
        onProgress: setBulkProgress,
      });
      downloadBlob(result.blob, result.zipFilename);
      toast(
        "success",
        `ZIP saved — ${result.exportedCount} ${format.toUpperCase()} ${
          result.exportedCount === 1 ? "code" : "codes"
        } + manifest.csv`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        toast("info", "Batch export cancelled");
      } else {
        toast("error", "Batch export failed — try again");
      }
    } finally {
      bulkAbortRef.current = null;
      setBulkExporting(false);
      setBulkExportFormat(null);
      setBulkProgress(null);
    }
  };

  const onCancelExport = () => {
    bulkAbortRef.current?.abort();
  };

  const removeItem = (id: string) => {
    /* pure update — the persistence effect writes it through */
    setHistory((h) => h.filter((x) => x.id !== id));
  };

  const clearAll = () => {
    setHistory([]);
    toast("info", "History cleared");
  };

  const filenameBase = `stitchcode-${type}-${summarize(type, forms).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) || "code"}`;

  /* one-tap rescue: push the picture settings toward the research-backed
     safe zone (stronger fade + brighter exposure; smaller inlay footprint)
     Also fixes common scan failures by adjusting contrast, EC level, and margins */
  const autoFix = () => {
    setStyle((s) => {
      const fixes: Partial<StyleState> = {
        logoFade: Math.max(s.logoFade, 0.4),
        logoBrightness: Math.max(s.logoBrightness, 1.5),
        logoContrast: Math.max(s.logoContrast, 1.3),
        logoScale: s.logoMode === "inlay" && s.logoScale > 0.4 ? 0.4 : s.logoScale,
      };
      
      // If using inlay mode without H error correction, switch to H
      if (s.logoMode === "inlay" && s.ec !== "H") {
        fixes.ec = "H";
      }
      
      // Ensure minimum margin for scan reliability
      if (s.margin < 4) {
        fixes.margin = 4;
      }
      
      // Improve foreground/background contrast if it's poor
      const fgLum = luminance(s.fg);
      const bgLum = luminance(s.bg);
      const contrast = (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05);
      if (contrast < 4.5) {
        // Default to dark on light if contrast is poor
        fixes.fg = "#1c1c1a";
        fixes.bg = "#ffffff";
      }
      
      // Ensure polarity is correct (dark on light)
      if (fgLum >= bgLum) {
        fixes.fg = "#1c1c1a";
        fixes.bg = "#ffffff";
      }
      
      return { ...s, ...fixes };
    });
    toast("info", "We nudged the picture settings — checking again…");
  };

  return (
    <section id="studio" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-16 sm:px-8">
      <Reveal className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Tele tone="accent" className="mb-3">the studio</Tele>
          <h2 className="font-display text-[clamp(26px,3.6vw,40px)] font-black leading-[1.02] tracking-tight text-ink">
            <Decode text="Pick, style, print." />
          </h2>
        </div>
        <p className="max-w-[300px] text-[13px] font-semibold leading-relaxed text-ink-dim">
          Everything you change re-encodes in real time. The proof panel re-runs every safety check on each keystroke.
        </p>
      </Reveal>

      <div className="space-y-6">
        <Reveal>
          <ContentForms
            type={type}
            setType={setType}
            forms={forms}
            patch={setForms}
            mode={mode}
            setMode={setMode}
            bulkProps={{
              bulkType,
              onChangeBulkType,
              source: bulkSource,
              onChangeSource: onChangeBulkSource,
              pasteText: bulkPasteText,
              onChangePasteText: onChangeBulkPasteText,
              csvFileName: bulkCsvFileName,
              csvHeaders: bulkCsvHeaders,
              csvHasHeader: bulkCsvHasHeader,
              onToggleCsvHeader,
              colMap: bulkColMap,
              onChangeColMap,
              onUploadCsvFile,
              onClearBulk,
              rows: validatedBulkRows,
              totalInputCount: bulkTotalInputCount,
              truncatedCount: bulkTruncatedCount,
              activeRowId: activeBulkRow?.id ?? null,
              onSelectRow: setActiveBulkRowId,
              onToggleSkipRow,
              onEditRow,
            }}
          />
        </Reveal>
        {/* on desktop the live proof sits side-by-side with the style settings */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Reveal className="min-w-0">
          <StylePanel
            style={style}
            setStyle={setStyle}
            mergePct={mergePct}
            logoWarning={logoWarning}
          />
        </Reveal>
        <Reveal className="min-w-0">
          <PreviewPanel
            payload={activePayload}
            matrix={activeMatrix}
            style={style}
            filenameBase={filenameBase}
            logoGrid={logoGrid}
            logoN={logoN}
            validationErrors={activeValidationErrors}
            onAutoFix={autoFix}
            bulk={
              mode === "bulk"
                ? {
                    activeRowNumber: activeBulkRow?.rowNumber ?? null,
                    activeLabel: activeBulkRow?.label || null,
                    totalRows: validatedBulkRows.length,
                    validCount: bulkValidCount,
                    errorCount: bulkErrorCount,
                    skippedCount: bulkSkippedCount,
                    exporting: bulkExporting,
                    exportFormat: bulkExportFormat,
                    progress: bulkProgress,
                    onExportZip,
                    onCancelExport,
                  }
                : undefined
            }
          />
        </Reveal>
        </div>
      </div>

      {/* vault locked — unlock prompt replaces history */}
      {vaultLocked && (
        <Reveal className="mt-10">
          <div className="rounded-[12px] border-[1.5px] border-ink bg-surface p-5 shadow-brutal-sm">
            <h3 className="flex items-center gap-2 font-display text-[17px] font-black tracking-tight text-ink">
              <Lock size={16} className="text-accent2" /> Your saved builds are locked
            </h3>
            <p className="mt-1.5 max-w-xl text-[12px] font-medium leading-relaxed text-ink-muted">
              They're encrypted with your passphrase — enter it to see and restore them. You can
              also keep making codes without unlocking.
            </p>
            <form
              className="mt-3.5 flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (unlockInput.trim()) {
                  onUnlock(unlockInput.trim());
                  setUnlockInput("");
                }
              }}
            >
              <input
                type="password"
                value={unlockInput}
                onChange={(e) => setUnlockInput(e.target.value)}
                placeholder="Your passphrase"
                aria-label="History passphrase"
                autoComplete="current-password"
                className="h-9 min-w-[220px] flex-1 rounded-full border-[1.5px] border-ink bg-surface2 px-4 text-[13px] font-medium text-ink focus:shadow-brutal-sm"
              />
              <button
                type="submit"
                className="flex h-9 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-ink px-4 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-bg shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
              >
                <Lock size={12} /> Unlock
              </button>
            </form>
          </div>
        </Reveal>
      )}

      {/* history */}
      {!vaultLocked && history.length > 0 && (
        <Reveal className="mt-10">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 font-display text-[17px] font-black tracking-tight text-ink">
              <History size={16} className="text-accent2" /> Recent builds
              <span className="rounded-full border border-line bg-surface2 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-dim">
                {history.length}
              </span>
            </h3>
            <Pill variant="ghost" className="!px-3.5 !py-1.5 !text-[10.5px]" onClick={clearAll}>
              <Trash2 size={12} /> Clear all
            </Pill>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {history.map((item) => {
              return (
                <div
                  key={item.id}
                  className="group relative w-[124px] shrink-0 overflow-hidden rounded-[12px] border-[1.5px] border-ink bg-surface shadow-brutal-sm transition-transform hover:-translate-y-1"
                >
                  <button
                    type="button"
                    onClick={() => restore(item)}
                    title="Restore this build"
                    aria-label="Restore this build"
                    className="block w-full p-2.5 text-left"
                    style={{ background: item.style.bg }}
                  >
                    <HistoryThumb item={item} />
                  </button>
                  <div className="flex items-center justify-between gap-1 border-t-[1.5px] border-line bg-surface2/70 py-1 pl-2.5 pr-1">
                    <span className="truncate font-mono text-[9px] font-bold uppercase tracking-[0.08em] text-ink-dim">
                      {item.type} · {timeAgo(item.ts)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label="Delete from history"
                      className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                  <span className="pointer-events-none absolute inset-x-0 bottom-8 flex justify-center opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 font-mono text-[8.5px] font-bold uppercase text-bg">
                      <RotateCcw size={9} /> restore
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </Reveal>
      )}
      {!vaultLocked && history.length === 0 && (
        <Reveal className="mt-10">
          <div className="flex items-center gap-3 rounded-[12px] border-[1.5px] border-dashed border-line bg-surface2/40 px-5 py-4">
            <History size={16} className="shrink-0 text-accent2" />
            <p className="font-mono text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-muted">
              Your builds will land here — autosaved on this device only
            </p>
          </div>
        </Reveal>
      )}

      {/* history privacy controls — honest about what protection means */}
      {historyLoaded && !vaultLocked && (
        <details className="mt-4 rounded-[12px] border-[1.5px] border-line bg-surface2/40">
          <summary className="flex min-h-[44px] cursor-pointer select-none items-center gap-2 px-5 py-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-muted">
            <Lock size={12} className="shrink-0" />
            {hasPassphrase
              ? "History is passphrase-protected on this device"
              : "Protect your history with a passphrase"}
          </summary>
          <div className="max-w-2xl px-5 pb-4">
            <p className="text-[12px] font-medium leading-relaxed text-ink-muted">
              {hasPassphrase ? (
                <>
                  Saved builds are encrypted with your passphrase — without it they can't be read,
                  on this device or any other. It cannot be recovered or reset; if you forget it,
                  the locked history is gone for good.
                </>
              ) : (
                <>
                  Right now saved builds are only <em>obfuscated</em> on this device — anyone with
                  access to this browser profile could read them. A passphrase encrypts them for
                  real (AES-256-GCM, PBKDF2 600k). It cannot be recovered if forgotten.
                </>
              )}
            </p>
            {hasPassphrase ? (
              <button
                type="button"
                onClick={onRemovePassphrase}
                className="mt-3 flex h-8 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
              >
                Remove passphrase
              </button>
            ) : (
              <form
                className="mt-3 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSetPassphrase();
                }}
              >
                <input
                  type="password"
                  value={passInput}
                  onChange={(e) => setPassInput(e.target.value)}
                  placeholder={`New passphrase (${PASSPHRASE_MIN}+ characters)`}
                  aria-label="New history passphrase"
                  autoComplete="new-password"
                  minLength={PASSPHRASE_MIN}
                  className="h-9 min-w-[240px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-4 text-[13px] font-medium text-ink focus:shadow-brutal-sm"
                />
                <button
                  type="submit"
                  className="flex h-9 items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-ink px-4 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-bg shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
                >
                  <Lock size={12} /> Protect
                </button>
              </form>
            )}
          </div>
        </details>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Footer                                                              */
/* ------------------------------------------------------------------ */
const MODULE_STRIP = Array.from({ length: 120 }, (_, i) => ((i * 2654435761) % 97) < 45);

function Footer() {
  return (
    <footer className="border-t-[1.5px] border-ink bg-ink text-bg">
      <div aria-hidden className="flex h-3 items-stretch gap-[3px] overflow-hidden border-b border-bg/15 px-3 py-[3px]">
        {MODULE_STRIP.map((b, i) => (
          <span key={i} className={`w-[6px] shrink-0 ${b ? "bg-bg/60" : ""}`} />
        ))}
      </div>
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-center">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-[8px] border-[1.5px] border-bg/40 bg-bg text-ink">
            <QrCode size={16} />
          </span>
          <div>
            <span className="block font-display text-[15px] font-black tracking-tight">
              RUN <span className="text-accent">STITCH</span>CODE
            </span>
            <span className="block font-mono text-[9px] font-bold uppercase tracking-[0.24em] text-bg/50">
              built local-first
            </span>
          </div>
        </div>
        <p className="max-w-[380px] text-[12.5px] font-semibold leading-relaxed text-bg/70">
          Everything is generated right in your browser.
          <span className="text-accent"> Nothing you create ever leaves this device.</span>
        </p>
        <div className="flex gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-bg/35 px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-bg/85">
            ✓ no trackers
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-bg/35 px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-bg/85">
            ✓ no cloud
          </span>
        </div>
      </div>
    </footer>
  );
}
