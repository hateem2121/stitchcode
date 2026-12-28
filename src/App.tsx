import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { domAnimation, LazyMotion, m, MotionConfig, animate } from "motion/react";
import { DropdownMenu as RadixDropdownMenu } from "radix-ui";
import {
  ArrowDown,
  Check,
  Lock,
  Moon,
  Palette,
  QrCode,
  Redo2,
  ScanLine,
  Shuffle,
  Sun,
  Trash2,
  Undo2,
  WifiOff,
} from "lucide-react";
import { sanitizeSvg } from "./lib/sanitizeSvg";
import {
  THEMES,
  applyTheme,
  getInitialTheme,
  persistTheme,
  type ThemeId,
} from "./lib/themes";
import type { QRType, FormState } from "./lib/payloads";
import { DEFAULT_FORMS, buildPayload, summarize, validateFields } from "./lib/payloads";
import { contrastRatio, createMatrix, type QRMatrix, luminance, renderSVG } from "./lib/qr";
import {
  PRIMARY_NAV_LINKS,
  PRINT_PRO_CAPABILITIES,
  buildFooterLinks,
  isElectronAppProtocol,
} from "./data/siteMetadata";
import { ToastProvider, Reveal, Pill, Seg, Tele, Tip, useToast } from "./components/ui";
import { ContentForms } from "./components/ContentForms";
import { StylePanel } from "./components/StylePanel";
import { DEFAULT_STYLE, toRenderOptions, type StyleState } from "./lib/style";
import { PreviewPanel } from "./components/PreviewPanel";
import { isSameBatchPreview, type BatchPreviewSnapshot } from "./lib/batchShared";
import { clearDraftSession, loadDraftSession, saveDraftSession } from "./lib/draftSession";
import { consumeShareTargetParams, subscribeLaunchQueueFiles } from "./lib/pwaLaunch";

const LazyBatchPanel = lazy(() =>
  import("./components/BatchPanel").then((mod) => ({ default: mod.BatchPanel })),
);
const LazyChecklist = lazy(() =>
  import("./components/Sections").then((mod) => ({ default: mod.Checklist })),
);
const LazyAnatomy = lazy(() =>
  import("./components/Sections").then((mod) => ({ default: mod.Anatomy })),
);
const LazyFAQ = lazy(() =>
  import("./components/Sections").then((mod) => ({ default: mod.FAQ })),
);
import { SITE_URL } from "./lib/site";
import { RecentBuilds } from "./components/RecentBuilds";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useLogoGrid } from "./lib/useLogoGrid";
import { usePrefersReducedMotion } from "./lib/usePrefersReducedMotion";
import {
  getSubstrate,
  useScanVerification,
  type ScanVerification,
  type SubstrateId,
} from "./lib/useScanVerification";
import {
  openVault,
  unlockVault,
  lockVault,
  resetVault,
  setPassphrase,
  removePassphrase,
  isPassphraseProtected,
  PASSPHRASE_MIN,
} from "./lib/crypto";
import {
  type HistoryItem,
  HISTORY_AUTOSAVE_DEBOUNCE_MS,
  PINNED_MAX,
  clearUnpinnedHistory,
  loadHistory,
  renameHistoryItem,
  saveHistory,
  sortHistory,
  togglePinHistory,
  trimHistoryForQuota,
  upsertAutosaveHistory,
} from "./lib/history";

/* ------------------------------------------------------------------ */
/* History helpers                                                     */
/* ------------------------------------------------------------------ */

function newHistoryId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeId>(getInitialTheme);

  const switchTheme = (id: ThemeId) => {
    setTheme(id);
    applyTheme(id);
    persistTheme(id);
  };

  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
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
                className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-100 focus:inline-flex focus:min-h-[36px] focus:items-center focus:rounded-full focus:border-[1.5px] focus:border-ink focus:bg-ink focus:px-3.5 focus:py-1.5 focus:font-mono focus:text-[12px] focus:font-bold focus:tracking-wide focus:text-bg focus:shadow-brutal-accent focus:outline-hidden"
              >
                Skip to main content
              </a>
              <Header theme={theme} onTheme={switchTheme} />
              <main id="main-content" tabIndex={-1} className="focus:outline-hidden">
                <ErrorBoundary>
                  <Workbench />
                </ErrorBoundary>
                <StudioStats />
                <Suspense fallback={<div id="checklist" className="min-h-[320px]" aria-hidden="true" />}>
                  <LazyChecklist />
                </Suspense>
                <Suspense fallback={<div id="anatomy" className="min-h-[420px]" aria-hidden="true" />}>
                  <LazyAnatomy />
                </Suspense>
                <Suspense fallback={<div id="faq" className="min-h-[280px]" aria-hidden="true" />}>
                  <LazyFAQ />
                </Suspense>
              </main>
              <Footer />
            </div>
          </div>
        </ToastProvider>
      </MotionConfig>
    </LazyMotion>
  );
}

/* ------------------------------------------------------------------ */
/* Header with quick-theme selector & accessible mobile theme popover  */
/* ------------------------------------------------------------------ */
function Header({ theme, onTheme }: { theme: ThemeId; onTheme: (t: ThemeId) => void }) {
  const reduced = usePrefersReducedMotion();
  const headerRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [mobileThemesOpen, setMobileThemesOpen] = useState(false);

  const activeThemeMeta = useMemo(
    () => THEMES.find((t) => t.id === theme) ?? THEMES[0],
    [theme],
  );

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

  /* Measure rendered header height inside rAF (avoids synchronous startup forced reflow) */
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof window === "undefined") return;
    let raf = 0;
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = Math.round(el.getBoundingClientRect().height);
        if (h > 0) {
          document.documentElement.style.setProperty("--header-h", `${h}px`);
        }
      });
    };
    sync();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(sync);
      ro.observe(el);
    }
    window.addEventListener("resize", sync, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  /* Auto-close mobile theme menu when viewport grows to desktop (>= 640px) or hash changes */
  useEffect(() => {
    if (!mobileThemesOpen || typeof window === "undefined") return;
    const closeMenu = () => setMobileThemesOpen(false);
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(min-width: 640px)") : null;
    const onMq = (e: MediaQueryListEvent) => {
      if (e.matches) closeMenu();
    };
    mq?.addEventListener?.("change", onMq);
    window.addEventListener("popstate", closeMenu);
    window.addEventListener("hashchange", closeMenu);
    return () => {
      mq?.removeEventListener?.("change", onMq);
      window.removeEventListener("popstate", closeMenu);
      window.removeEventListener("hashchange", closeMenu);
    };
  }, [mobileThemesOpen]);

  const pickRandomTheme = () => {
    const others = THEMES.filter((t) => t.id !== theme);
    onTheme(others[Math.floor(Math.random() * others.length)].id);
  };

  return (
    <>
      <header
        ref={headerRef}
        className="relative sticky top-0 z-50 border-b-[1.5px] border-ink bg-bg/90 backdrop-blur-md"
      >
        <div className="electron-mac-inset mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-8 sm:py-3">
          <a href="#top" className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border-[1.5px] border-ink bg-active-bg text-active-ink shadow-brutal-accent">
              <QrCode size={18} />
            </span>
            <span className="min-w-0 leading-none">
              <span className="block whitespace-nowrap font-display text-[15px] font-black tracking-tight sm:text-[16px]">
                RUN <span className="text-accent2">STITCH</span>CODE
              </span>
              <span className="block truncate font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-ink-muted sm:tracking-[0.22em]">
                qr code studio
              </span>
            </span>
          </a>

          {/* Primary inline nav appears only at lg (1024px+) so 768–1023px tablets never collide with the brand mark */}
          <nav aria-label="Primary" className="hidden shrink-0 items-center gap-1 lg:flex lg:gap-1.5">
            {PRIMARY_NAV_LINKS.map(({ label, href }) => (
              <a
                key={href}
                href={href}
                className="inline-flex min-h-[36px] items-center rounded-md px-3 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-ink-dim transition-colors hover:text-accent2"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Tele tone="ok" className="hidden min-[380px]:inline-flex xl:hidden">
              <WifiOff size={11} /> Offline
            </Tele>
            <Tele tone="ok" className="max-xl:hidden">
              <WifiOff size={11} /> 100% offline
            </Tele>

            {/* Mobile (<640px): 44x44 accessible Radix DropdownMenu (full Arrow/Tab/Escape focus handling) */}
            <div className="sm:hidden">
              <RadixDropdownMenu.Root open={mobileThemesOpen} onOpenChange={setMobileThemesOpen}>
                <RadixDropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={`Choose theme (current: ${activeThemeMeta.name})`}
                    className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink bg-surface shadow-brutal-sm"
                  >
                    <span
                      aria-hidden="true"
                      className="h-6 w-6 rounded-full border-[1.5px] border-ink"
                      style={{
                        background: `linear-gradient(135deg, ${activeThemeMeta.bg} 0 50%, ${activeThemeMeta.accent} 50% 100%)`,
                      }}
                    />
                    <span className="sr-only">Theme</span>
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-ink bg-active-bg text-active-ink"
                    >
                      <Palette size={9} />
                    </span>
                  </button>
                </RadixDropdownMenu.Trigger>
                <RadixDropdownMenu.Portal>
                  <RadixDropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    aria-label="Color themes"
                    className="z-70 w-60 rounded-[12px] border-[1.5px] border-ink bg-surface p-1.5 shadow-brutal focus-visible:outline-hidden"
                  >
                    <RadixDropdownMenu.RadioGroup
                      value={theme}
                      onValueChange={(v) => onTheme(v as ThemeId)}
                    >
                      {THEMES.map((t) => {
                        const active = theme === t.id;
                        return (
                          <RadixDropdownMenu.RadioItem
                            key={t.id}
                            value={t.id}
                            className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left outline-hidden transition-colors data-[highlighted]:bg-surface2 ${
                              active ? "bg-active-bg text-active-ink data-[highlighted]:bg-active-bg" : "text-ink"
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className="h-5 w-5 shrink-0 rounded-full border-[1.5px] border-ink"
                                style={{
                                  background: `linear-gradient(135deg, ${t.bg} 0 50%, ${t.accent} 50% 100%)`,
                                }}
                              />
                              <span className="min-w-0">
                                <span className="block text-[12.5px] font-bold leading-tight">{t.name}</span>
                                <span
                                  className={`block font-mono text-[11px] font-semibold ${
                                    active ? "text-active-ink/80" : "text-ink-muted"
                                  }`}
                                >
                                  {t.tag}
                                </span>
                              </span>
                            </span>
                            {active && <Check size={14} aria-hidden="true" />}
                          </RadixDropdownMenu.RadioItem>
                        );
                      })}
                    </RadixDropdownMenu.RadioGroup>
                    <RadixDropdownMenu.Separator className="my-1 border-t border-line" />
                    <RadixDropdownMenu.Item
                      onSelect={pickRandomTheme}
                      className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-2 font-mono text-[12px] font-bold text-ink outline-hidden data-[highlighted]:bg-surface2"
                    >
                      <Shuffle size={14} aria-hidden="true" /> Surprise me
                    </RadixDropdownMenu.Item>
                  </RadixDropdownMenu.Content>
                </RadixDropdownMenu.Portal>
              </RadixDropdownMenu.Root>
            </div>

            {/* Desktop (>=640px): clearly labeled Theme switcher + quick Light/Dark toggle */}
            <div className="hidden items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface py-1 pl-2.5 pr-1 shadow-brutal-sm sm:flex">
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                Theme
              </span>
              {THEMES.map((t) => (
                <Tip key={t.id} text={`${t.name} · ${t.tag}`}>
                  <m.button
                    type="button"
                    aria-label={`Switch to ${t.name} theme`}
                    aria-pressed={theme === t.id}
                    onClick={() => onTheme(t.id)}
                    whileHover={reduced ? undefined : { scale: 1.1 }}
                    whileTap={reduced ? undefined : { scale: 0.9 }}
                    transition={{ type: "spring", stiffness: 500, damping: 24 }}
                    className={`relative h-7 w-7 cursor-pointer overflow-hidden rounded-full border-[1.5px] ${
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
                  </m.button>
                </Tip>
              ))}
              <Tip text={theme === "charcoal" ? "Switch to light mode" : "Switch to dark mode"}>
                <button
                  type="button"
                  aria-label="Dark mode"
                  aria-pressed={theme === "charcoal"}
                  onClick={() => onTheme(theme === "charcoal" ? "alpine" : "charcoal")}
                  className="ml-0.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 text-ink-dim hover:border-ink hover:text-ink"
                >
                  {theme === "charcoal" ? <Sun size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
                </button>
              </Tip>
              <Tip text="Surprise me with a theme">
                <m.button
                  type="button"
                  aria-label="Random theme"
                  onClick={pickRandomTheme}
                  whileHover={reduced ? undefined : { scale: 1.1, rotate: 12 }}
                  whileTap={reduced ? undefined : { scale: 0.9, rotate: -12 }}
                  transition={{ type: "spring", stiffness: 500, damping: 24 }}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 text-ink-dim hover:border-ink hover:text-ink"
                >
                  <Shuffle size={12} aria-hidden="true" />
                </m.button>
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
      <nav aria-label="Primary mobile" className="border-b border-ink/15 bg-bg/85 lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-1 overflow-x-auto px-3 py-1 sm:px-8">
          {PRIMARY_NAV_LINKS.map(({ label, href }) => (
            <a
              key={href}
              href={href}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-md px-2.5 py-1.5 text-[12px] font-extrabold uppercase tracking-[0.05em] text-ink-dim transition-colors hover:text-accent2"
            >
              {label}
            </a>
          ))}
        </div>
      </nav>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Compact intro strip & lower studio stats                            */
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
      <span className="mt-1 block font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-muted">
        {label}
      </span>
    </div>
  );
}

function StudioStats() {
  return (
    <section aria-label="Studio highlights" className="mx-auto max-w-6xl px-5 pb-6 sm:px-8">
      <Reveal>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Stat n={8} label="ways to share (7 + GS1)" delay={0.1} />
          <Stat n={5} label="material tests" delay={0.2} />
          <Stat n={0} label="data sent out" delay={0.3} />
        </div>
      </Reveal>
    </section>
  );
}

function CompactIntro({
  studioMode,
  onStudioModeChange,
  workspace,
  onWorkspaceChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  studioMode: StudioMode;
  onStudioModeChange: (next: StudioMode) => void;
  workspace: WorkspaceView;
  onWorkspaceChange: (next: WorkspaceView) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const reduced = usePrefersReducedMotion();
  const proMode = studioMode === "pro";

  return (
    <section id="top" className="mx-auto max-w-6xl px-5 pt-3.5 pb-3 sm:px-8 sm:pt-5 sm:pb-4">
      <div className="flex flex-col justify-between gap-3 border-b-[1.5px] border-line pb-3.5 sm:gap-4 sm:pb-4 lg:flex-row lg:items-end">
        <div className="min-w-0 space-y-1.5 sm:space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <Tele tone="accent">QR code studio</Tele>
            <Tele tone="ok">no signup</Tele>
            <Tele tone="ok">works offline</Tele>
          </div>
          <h1 className="text-balance font-display text-[clamp(24px,3.2vw,38px)] font-black leading-[1.08] tracking-[-0.025em] text-ink">
            Codes that scan{" "}
            <span className="relative inline-block">
              <span className="relative z-10">first try,</span>
              <span className="pointer-events-none absolute inset-x-0 bottom-[-0.06em] z-0 h-[0.22em] -skew-x-[8deg]">
                <m.span
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: 0.2, type: "spring", stiffness: 140, damping: 22 }}
                  className="block h-full w-full origin-left bg-accent"
                />
              </span>
            </span>{" "}
            every time.
          </h1>
          <p className="max-w-2xl text-[13.5px] font-semibold leading-snug text-ink-dim sm:text-[14px]">
            Stitchcode builds your QR codes right on this page — no servers, no waiting.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Tip text="Undo last change (⌘Z / Ctrl+Z)">
              <button
                type="button"
                aria-label="Undo last change"
                aria-keyshortcuts="Meta+Z Control+Z"
                disabled={!canUndo}
                onClick={onUndo}
                className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3 text-ink shadow-brutal-sm transition-colors hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-[36px] lg:min-w-[36px]"
              >
                <Undo2 size={14} aria-hidden="true" />
                <span className="hidden text-[11.5px] font-extrabold sm:inline">Undo</span>
              </button>
            </Tip>
            <Tip text="Redo change (⇧⌘Z / Ctrl+Y)">
              <button
                type="button"
                aria-label="Redo change"
                aria-keyshortcuts="Meta+Shift+Z Control+Y"
                disabled={!canRedo}
                onClick={onRedo}
                className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3 text-ink shadow-brutal-sm transition-colors hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-[36px] lg:min-w-[36px]"
              >
                <Redo2 size={14} aria-hidden="true" />
                <span className="hidden text-[11.5px] font-extrabold sm:inline">Redo</span>
              </button>
            </Tip>
          </div>
          <Pill
            variant="ghost"
            className="min-h-[44px] px-3.5! py-2! text-[12px]! lg:min-h-[36px]"
            onClick={() =>
              document
                .getElementById("checklist")
                ?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth" })
            }
          >
            <ScanLine size={13} aria-hidden="true" /> See the tips
          </Pill>
          <div className="w-[216px]">
            <span id="studio-mode-label" className="sr-only">
              Studio mode
            </span>
            <Seg<StudioMode>
              aria-labelledby="studio-mode-label"
              value={studioMode}
              onChange={onStudioModeChange}
              options={[
                { value: "studio", label: "Studio" },
                { value: "pro", label: "Print Pro" },
              ]}
            />
          </div>
          {proMode && (
            <div className="w-[216px]">
              <span id="workspace-view-label" className="sr-only">
                Workspace view
              </span>
              <Seg<WorkspaceView>
                aria-labelledby="workspace-view-label"
                value={workspace}
                onChange={onWorkspaceChange}
                options={[
                  { value: "single", label: "Single code" },
                  { value: "batch", label: "Batch CSV" },
                ]}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

type MobileStep = "content" | "style" | "preview";

function MobilePreviewBar({
  matrix,
  style,
  logoGrid,
  logoN,
  hasValidationErrors,
  isEmptyUntouched,
  verification,
  activeStep,
  onSelectStep,
  title = "Live QR preview",
  actionLabel = "See my QR",
}: {
  matrix: QRMatrix | null;
  style: StyleState;
  logoGrid: Uint8Array | null;
  logoN: number;
  hasValidationErrors: boolean;
  isEmptyUntouched?: boolean;
  verification: ScanVerification;
  activeStep: MobileStep;
  onSelectStep: (step: MobileStep) => void;
  title?: string;
  actionLabel?: string;
}) {
  const [compactKeyboard, setCompactKeyboard] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 1024px)").matches
      : false,
  );
  const effectiveMatrix = hasValidationErrors ? null : matrix;

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  /* Collapse secondary live strip when a virtual phone keyboard compresses viewport < 480px */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => {
      const h = window.visualViewport?.height ?? window.innerHeight;
      const focused = document.activeElement;
      const typing =
        focused instanceof HTMLElement &&
        (focused.tagName === "INPUT" || focused.tagName === "TEXTAREA");
      setCompactKeyboard(h < 480 && typing);
    };
    check();
    window.visualViewport?.addEventListener("resize", check);
    window.addEventListener("resize", check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", check);
    return () => {
      window.visualViewport?.removeEventListener("resize", check);
      window.removeEventListener("resize", check);
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", check);
    };
  }, []);

  /* Skip redundant SVG + DOMPurify work on desktop where this bar is lg:hidden */
  const thumbSvg = useMemo(() => {
    if (!effectiveMatrix || isDesktop || activeStep === "preview") return "";
    const opts = toRenderOptions(style, logoGrid, logoN);
    return sanitizeSvg(renderSVG(effectiveMatrix, opts, 96));
  }, [effectiveMatrix, isDesktop, activeStep, style, logoGrid, logoN]);

  const status = useMemo(() => {
    if (isEmptyUntouched) {
      return {
        textClass: "text-ink-muted",
        dotClass: "bg-ink-muted",
        label: "ready when you type",
      };
    }
    if (hasValidationErrors || !effectiveMatrix) {
      return {
        textClass: "text-danger",
        dotClass: "bg-danger",
        label: "fix step 01",
      };
    }
    if (verification.verifying) {
      return {
        textClass: "text-warn",
        dotClass: "bg-warn pulse-dot",
        label: "checking…",
      };
    }
    if (verification.effectiveVerdict === "ready") {
      return {
        textClass: "text-ok",
        dotClass: "bg-ok",
        label: "ready to scan",
      };
    }
    if (verification.effectiveVerdict === "risk") {
      return {
        textClass: "text-danger",
        dotClass: "bg-danger",
        label: "scan risk",
      };
    }
    return {
      textClass: "text-warn",
      dotClass: "bg-warn",
      label: "check notes",
    };
  }, [
    isEmptyUntouched,
    hasValidationErrors,
    effectiveMatrix,
    verification.verifying,
    verification.effectiveVerdict,
  ]);

  const jumpToPreview = () => {
    onSelectStep("preview");
    window.requestAnimationFrame(() => {
      document.getElementById("preview")?.focus?.({ preventScroll: true });
    });
  };

  return (
    <div
      role="region"
      aria-label="Mobile studio steps and live QR preview"
      data-testid="mobile-preview-bar"
      className="sticky top-[var(--header-h,61px)] z-30 mb-4 space-y-2 lg:hidden"
    >
      {/* Sticky 3-step phone switcher — jumps straight to full Step 03 with 0px scroll! */}
      <div
        role="tablist"
        aria-label="Studio steps"
        onKeyDown={(e) => {
          const order: MobileStep[] = ["content", "style", "preview"];
          const idx = order.indexOf(activeStep);
          let nextIdx = -1;
          if (e.key === "ArrowRight") nextIdx = (idx + 1) % order.length;
          else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + order.length) % order.length;
          else if (e.key === "Home") nextIdx = 0;
          else if (e.key === "End") nextIdx = order.length - 1;
          if (nextIdx !== -1) {
            e.preventDefault();
            onSelectStep(order[nextIdx]);
          }
        }}
        className="grid grid-cols-3 gap-1 rounded-[12px] border-[1.5px] border-ink bg-surface/95 p-1 shadow-brutal-sm backdrop-blur-md"
      >
        {(
          [
            { id: "content", label: "01 Content", panelId: "step-panel-content" },
            { id: "style", label: "02 Style", panelId: "step-panel-style" },
            { id: "preview", label: "03 Your QR", panelId: "preview" },
          ] as const
        ).map((tab) => {
          const selected = activeStep === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={tab.panelId}
              tabIndex={selected ? 0 : -1}
              onClick={() => onSelectStep(tab.id)}
              className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-2 text-[12px] font-extrabold transition-colors ${
                selected
                  ? "bg-active-bg text-active-ink shadow-brutal-accent"
                  : "text-ink-dim hover:bg-surface2 hover:text-ink"
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === "preview" && (
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${status.dotClass}`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Compact live preview strip (hidden while already viewing Step 03 or while virtual phone keyboard is open) */}
      {activeStep !== "preview" && !compactKeyboard && (
        <div className="flex min-h-[56px] items-center justify-between gap-2.5 rounded-[12px] border-[1.5px] border-ink bg-surface/95 px-3 py-1.5 shadow-brutal-sm backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              data-testid="mobile-preview-thumb"
              className={`flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-ink p-0.5 ${
                style.transparentBg ? "bg-checkerboard-light" : "bg-white"
              }`}
              style={effectiveMatrix && !style.transparentBg ? { background: style.bg } : undefined}
            >
              {effectiveMatrix && thumbSvg ? (
                <div
                  className="qr-live h-full w-full"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: thumbSvg }}
                />
              ) : (
                <ScanLine size={16} className={isEmptyUntouched ? "text-ink-muted" : "text-danger"} aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <span className="block truncate font-display text-[12.5px] font-black leading-tight text-ink">
                {title}
              </span>
              <span
                data-testid="mobile-preview-status"
                className={`mt-0.5 flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] ${status.textClass}`}
              >
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dotClass}`}
                  aria-hidden="true"
                />
                <span className="truncate">{status.label}</span>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={jumpToPreview}
            aria-label={`${actionLabel} (Step 03 Your QR code)`}
            className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-active-bg px-3.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-active-ink shadow-brutal-accent transition-transform active:scale-95"
          >
            {actionLabel} <ArrowDown size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Workbench + history                                                 */
/* ------------------------------------------------------------------ */
type StudioMode = "studio" | "pro";
type WorkspaceView = "single" | "batch";
const MODE_STORAGE_KEY = "stitchcode:mode";

function getInitialStudioMode(): StudioMode {
  try {
    return window.localStorage.getItem(MODE_STORAGE_KEY) === "pro" ? "pro" : "studio";
  } catch {
    return "studio";
  }
}

function Workbench() {
  const toast = useToast();
  const reduced = usePrefersReducedMotion();
  const initialLaunch = useMemo(() => {
    const shared = consumeShareTargetParams(undefined, false);
    const draft = loadDraftSession();
    return { shared, draft };
  }, []);
  const [studioMode, setStudioMode] = useState<StudioMode>(getInitialStudioMode);
  const [workspace, setWorkspace] = useState<WorkspaceView>("single");
  const [mobileStep, setMobileStep] = useState<MobileStep>("content");
  const [type, setType] = useState<QRType>(
    () => initialLaunch.shared?.type ?? initialLaunch.draft?.type ?? "url",
  );
  const [forms, setForms] = useState<FormState>(() => {
    const base = initialLaunch.draft?.forms ?? DEFAULT_FORMS;
    if (initialLaunch.shared) {
      return { ...base, [initialLaunch.shared.type]: initialLaunch.shared.value };
    }
    return base;
  });
  const [style, setStyleState] = useState<StyleState>(() => initialLaunch.draft?.style ?? DEFAULT_STYLE);
  const [substrate, setSubstrate] = useState<SubstrateId>(() => initialLaunch.draft?.substrate ?? "white");
  const [batchRawText, setBatchRawText] = useState(() => initialLaunch.draft?.batchRawText ?? "");
  const [batchSampleIndex, setBatchSampleIndex] = useState(0);
  const [autoFixSnapshot, setAutoFixSnapshot] = useState<StyleState | null>(null);
  const [batchPreview, setBatchPreview] = useState<BatchPreviewSnapshot>({
    hasRows: false,
    rowIndex: 0,
    totalRows: 0,
    filename: "",
    payload: "",
    captionOverride: "",
    error: null,
  });

  /* Wrap setStyle so any manual style edit or Reset clears the stale yellow Auto-Fix banner */
  const setStyle = useCallback(
    (updater: StyleState | ((prev: StyleState) => StyleState)) => {
      setAutoFixSnapshot(null);
      setStyleState(updater);
    },
    [],
  );

  /* Global Workbench Undo / Redo stack (Cmd/Ctrl+Z & Cmd/Ctrl+Shift+Z).
     Flushes any pending <350ms keystroke immediately before Undo so Undo never skips 2 steps. */
  type Snapshot = { type: QRType; forms: FormState; style: StyleState };
  const MAX_UNDO = 30;
  const undoPastRef = useRef<Snapshot[]>([]);
  const undoFutureRef = useRef<Snapshot[]>([]);
  const undoTimerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<Snapshot>({ type, forms, style });
  const latestLiveRef = useRef<Snapshot>({ type, forms, style });
  const applyingUndoRef = useRef(false);
  const [committedSnap, setCommittedSnap] = useState<Snapshot>(() => ({ type, forms, style }));
  const [undoCounts, setUndoCounts] = useState({ past: 0, future: 0 });

  useEffect(() => {
    latestLiveRef.current = { type, forms, style };
  }, [type, forms, style]);

  useEffect(() => {
    if (applyingUndoRef.current) {
      applyingUndoRef.current = false;
      lastCommittedRef.current = { type, forms, style };
      return;
    }
    const prev = lastCommittedRef.current;
    if (prev.type === type && prev.forms === forms && prev.style === style) return;
    undoFutureRef.current = [];
    const t = window.setTimeout(() => {
      undoTimerRef.current = null;
      const committed = lastCommittedRef.current;
      if (committed.type === type && committed.forms === forms && committed.style === style) return;
      undoPastRef.current = [...undoPastRef.current.slice(-(MAX_UNDO - 1)), committed];
      undoFutureRef.current = [];
      lastCommittedRef.current = { type, forms, style };
      setCommittedSnap({ type, forms, style });
      setUndoCounts({ past: undoPastRef.current.length, future: 0 });
    }, 350);
    undoTimerRef.current = t;
    return () => {
      window.clearTimeout(t);
      if (undoTimerRef.current === t) undoTimerRef.current = null;
    };
  }, [type, forms, style]);

  const handleUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const live = latestLiveRef.current;
    const committed = lastCommittedRef.current;
    if (live.type !== committed.type || live.forms !== committed.forms || live.style !== committed.style) {
      undoPastRef.current = [...undoPastRef.current.slice(-(MAX_UNDO - 1)), committed];
      lastCommittedRef.current = live;
    }
    const prev = undoPastRef.current.pop();
    if (!prev) return;
    undoFutureRef.current.push(lastCommittedRef.current);
    applyingUndoRef.current = true;
    setType(prev.type);
    setForms(prev.forms);
    setStyleState(prev.style);
    setCommittedSnap(prev);
    setAutoFixSnapshot(null);
    setUndoCounts({ past: undoPastRef.current.length, future: undoFutureRef.current.length });
    toast("info", "Undid last change");
  }, [toast]);

  const handleRedo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    const next = undoFutureRef.current.pop();
    if (!next) return;
    undoPastRef.current.push(lastCommittedRef.current);
    applyingUndoRef.current = true;
    setType(next.type);
    setForms(next.forms);
    setStyleState(next.style);
    setCommittedSnap(next);
    setAutoFixSnapshot(null);
    setUndoCounts({ past: undoPastRef.current.length, future: undoFutureRef.current.length });
    toast("info", "Redid change");
  }, [toast]);

  /* Persist active draft & Batch CSV buffer in sessionStorage so refreshes never wipe work,
     while never re-writing drafts while the encrypted vault is locked. */
  const latestDraftRef = useRef({ type, forms, style, substrate, batchRawText });
  const vaultLockedRef = useRef(false);
  const suppressDraftFlushRef = useRef(false);
  useEffect(() => {
    if (vaultLockedRef.current) return;
    suppressDraftFlushRef.current = false;
    latestDraftRef.current = { type, forms, style, substrate, batchRawText };
    const t = window.setTimeout(() => {
      if (!suppressDraftFlushRef.current && !vaultLockedRef.current) {
        saveDraftSession(latestDraftRef.current);
      }
    }, 200);
    return () => window.clearTimeout(t);
  }, [type, forms, style, substrate, batchRawText]);

  useEffect(() => {
    const flush = () => {
      if (!suppressDraftFlushRef.current && !vaultLockedRef.current) {
        saveDraftSession(latestDraftRef.current);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  /* Wire PWA manifest share_target URL cleanup + toast and file_handlers (.csv / .tsv) */
  useEffect(() => {
    const cleanedShare = consumeShareTargetParams(undefined, true);
    if (cleanedShare) {
      toast("success", cleanedShare.type === "url" ? "Shared link loaded into Step 01" : "Shared text loaded into Step 01");
    }
    subscribeLaunchQueueFiles(
      (filename, content) => {
        setStudioMode("pro");
        setWorkspace("batch");
        setBatchRawText(content);
        setBatchSampleIndex(0);
        toast("success", `Opened ${filename} in Batch CSV`);
      },
      (msg) => toast("error", msg),
    );
  }, [toast]);

  const proMode = studioMode === "pro";
  const isBatchMode = proMode && workspace === "batch";

  /* Guard accidental tab close/reload when user has unsaved Batch CSV rows */
  useEffect(() => {
    if (!isBatchMode || !batchRawText.trim()) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isBatchMode, batchRawText]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        const live = latestLiveRef.current;
        const committed = lastCommittedRef.current;
        const hasPendingDiff =
          live.type !== committed.type || live.forms !== committed.forms || live.style !== committed.style;
        if (undoPastRef.current.length > 0 || hasPendingDiff) {
          e.preventDefault();
          handleUndo();
        }
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        if (undoFutureRef.current.length > 0) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleBatchPreviewChange = useCallback((next: BatchPreviewSnapshot) => {
    setBatchPreview((prev) => (isSameBatchPreview(prev, next) ? prev : next));
  }, []);

  const switchStudioMode = (next: StudioMode) => {
    setStudioMode(next);
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, next);
    } catch {
      /* storage unavailable */
    }
    if (next === "studio") {
      setWorkspace("single");
      if (type === "gs1") setType("url");
    }
  };
  const [history, setHistory] = useState<HistoryItem[]>([]);
  /* autosave waits for the initial load so a fresh first save can never
     clobber stored builds with a single-entry list */
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [vaultUnavailable, setVaultUnavailable] = useState(false);
  const [hasPassphrase, setHasPassphrase] = useState(false);

  useEffect(() => {
    vaultLockedRef.current = vaultLocked;
  }, [vaultLocked]);

  // Open the encrypted vault, then load history (cancellable — the promise
  // can resolve after StrictMode's unmount/remount cycle). While a
  // passphrase-protected vault is locked, loading and autosave both wait.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const status = await openVault();
      if (cancelled) return;
      setHasPassphrase(isPassphraseProtected());
      if (status === "unavailable") {
        setVaultUnavailable(true);
        setHistoryLoaded(true);
        return;
      }
      if (status === "locked") {
        setVaultLocked(true);
        return;
      }
      const items = await loadHistory();
      if (cancelled) return;
      setHistory(sortHistory(items));
      setHistoryLoaded(true);
    })().catch(() => {
      if (!cancelled) {
        setVaultUnavailable(true);
        setHistoryLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onUnlock = async (pass: string) => {
    try {
      const ok = await unlockVault(pass);
      if (!ok) {
        toast("error", "Wrong passphrase — try again");
        return;
      }
      setVaultLocked(false);
      const items = await loadHistory();
      setHistory(sortHistory(items));
      setHistoryLoaded(true);
      toast("success", "History unlocked");
    } catch {
      toast("error", "Couldn't unlock history — browser storage may be blocked");
    }
  };

  const [unlockInput, setUnlockInput] = useState("");
  const [passInput, setPassInput] = useState("");
  const [passConfirmInput, setPassConfirmInput] = useState("");
  const [confirmWipeVault, setConfirmWipeVault] = useState(false);
  const [confirmRemovePass, setConfirmRemovePass] = useState(false);

  const onSetPassphrase = async () => {
    const pass = passInput.trim();
    if (pass.length < PASSPHRASE_MIN) {
      toast("error", `Passphrase needs at least ${PASSPHRASE_MIN} characters`);
      return;
    }
    if (pass !== passConfirmInput.trim()) {
      toast("error", "Passphrases don't match — type both fields identically");
      return;
    }
    try {
      const ok = await setPassphrase(pass);
      if (ok) {
        setHasPassphrase(true);
        setPassInput("");
        setPassConfirmInput("");
        toast("success", "History protected — remember that passphrase, it can't be recovered");
      } else {
        toast("error", "Couldn't set the passphrase — try again");
      }
    } catch {
      toast("error", "Couldn't protect history — browser storage may be blocked");
    }
  };

  const onLockNow = () => {
    lockVault();
    vaultLockedRef.current = true;
    suppressDraftFlushRef.current = true;
    clearDraftSession();
    setHistory([]);
    setHistoryLoaded(false);
    setVaultLocked(true);
    setConfirmRemovePass(false);
    toast("info", "History locked — enter your passphrase to view saved builds");
  };

  const onRemovePassphrase = async () => {
    try {
      await removePassphrase();
      setHasPassphrase(false);
      setConfirmRemovePass(false);
      toast("info", "Passphrase removed — history is back to standard local saving");
    } catch {
      toast("error", "Couldn't remove passphrase — try again");
    }
  };

  const onResetLockedVault = async () => {
    try {
      await resetVault();
      suppressDraftFlushRef.current = true;
      clearDraftSession();
      setVaultLocked(false);
      setHasPassphrase(false);
      setConfirmWipeVault(false);
      setHistory([]);
      setHistoryLoaded(true);
      toast("info", "Locked vault wiped — starting fresh on this device");
    } catch {
      toast("error", "Couldn't reset vault — browser storage may be blocked");
    }
  };
  
  const saveTimer = useRef<number | null>(null);

  const payload = useMemo(() => buildPayload(type, forms), [type, forms]);

  /* blocking validation problems, checked against the SELECTED EC level so
     over-capacity and incomplete payloads gate matrix creation, exports,
     and history autosave */
  const validation = useMemo(
    () => validateFields(type, forms, style.ec),
    [type, forms, style.ec],
  );
  const validationErrors = validation.errors;

  const singleMatrix: QRMatrix | null = useMemo(() => {
    if (!payload || validationErrors.length > 0) return null;
    try {
      return createMatrix(payload, style.ec);
    } catch {
      return null; // payload over capacity for this EC level
    }
  }, [payload, style.ec, validationErrors.length]);

  /* active preview inputs: in Batch CSV mode, drive PreviewPanel & MobilePreviewBar
     from the selected CSV row (or a clean sample placeholder when empty) */
  const activeStyle: StyleState = useMemo(() => {
    if (isBatchMode && batchPreview.hasRows && batchPreview.captionOverride) {
      return { ...style, frameText: batchPreview.captionOverride };
    }
    return style;
  }, [isBatchMode, batchPreview.hasRows, batchPreview.captionOverride, style]);

  const activePayload = isBatchMode
    ? batchPreview.hasRows
      ? batchPreview.error
        ? ""
        : batchPreview.payload
      : SITE_URL
    : payload;

  const { activeMatrix, activeValidationErrors } = useMemo(() => {
    if (!isBatchMode) {
      return { activeMatrix: singleMatrix, activeValidationErrors: validationErrors };
    }
    if (batchPreview.hasRows && batchPreview.error) {
      return { activeMatrix: null, activeValidationErrors: [batchPreview.error] };
    }
    if (!activePayload) {
      return { activeMatrix: null, activeValidationErrors: [] as string[] };
    }
    try {
      return {
        activeMatrix: createMatrix(activePayload, activeStyle.ec),
        activeValidationErrors: [] as string[],
      };
    } catch {
      return {
        activeMatrix: null,
        activeValidationErrors: [`Payload exceeds level ${activeStyle.ec} QR capacity`],
      };
    }
  }, [isBatchMode, singleMatrix, validationErrors, batchPreview.hasRows, batchPreview.error, activePayload, activeStyle.ec]);

  /* rasterise the uploaded mark into a module grid for the merge */
  const {
    grid: logoGrid,
    n: logoN,
    warning: logoWarning,
    inlaySafety,
    clamped: inlayClamped,
  } = useLogoGrid(
    activeStyle.logo,
    activeMatrix,
    {
      scale: activeStyle.logoScale,
      threshold: activeStyle.logoThreshold,
      edge: activeStyle.logoEdge,
      bg: activeStyle.transparentBg ? "transparent" : activeStyle.bg,
      mode: activeStyle.logoMode,
      ec: activeStyle.ec,
      brightness: activeStyle.logoBrightness,
      contrast: activeStyle.logoContrast,
      fade: activeStyle.logoFade,
    },
  );

  /* how much of the code the merged mark currently replaces */
  const mergePct =
    activeMatrix && logoN > 0
      ? Math.round(((logoN * logoN) / (activeMatrix.size * activeMatrix.size)) * 100)
      : null;

  /* shared live scan verification state read by both PreviewPanel and MobilePreviewBar */
  const verification = useScanVerification({
    payload: activePayload,
    matrix: activeValidationErrors.length > 0 ? null : activeMatrix,
    style: activeStyle,
    logoGrid,
    logoN,
    substrate,
    inlaySafety,
    inlayClamped,
    proMode,
    enabled: true,
  });

  /* autosave history (debounced). Skips when private browsing blocks storage. */
  useEffect(() => {
    if (isBatchMode || vaultUnavailable || !payload || !singleMatrix || validationErrors.length > 0 || !historyLoaded) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const sanitizedForms: FormState =
        forms.wifi.encryption === "nopass" && forms.wifi.password
          ? { ...forms, wifi: { ...forms.wifi, password: "" } }
          : forms;
      const item: HistoryItem = {
        id: newHistoryId(),
        ts: Date.now(),
        type,
        forms: sanitizedForms,
        style,
        payload,
      };
      setHistory((h) => upsertAutosaveHistory(h, item));
    }, HISTORY_AUTOSAVE_DEBOUNCE_MS);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [isBatchMode, vaultUnavailable, payload, singleMatrix, validationErrors.length, type, forms, style, historyLoaded]);

  /* single persistence point: skips cleanly when IndexedDB is unavailable */
  const persistTimer = useRef<number | null>(null);
  useEffect(() => {
    if (!historyLoaded || vaultUnavailable) return;
    if (persistTimer.current) window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(async () => {
      try {
        await saveHistory(history);
      } catch {
        /* quota exceeded — shed unpinned entries first to protect pinned builds */
        const trimmed = trimHistoryForQuota(history);
        try {
          await saveHistory(trimmed);
        } catch {
          const pinnedOnly = history.filter((item) => item.pinned);
          if (pinnedOnly.length > 0 && pinnedOnly.length < trimmed.length) {
            try {
              await saveHistory(pinnedOnly);
              return;
            } catch {
              /* fall through to error toast */
            }
          }
          toast("error", "Couldn't save history — browser storage is full");
        }
      }
    }, 300);
    return () => {
      if (persistTimer.current) window.clearTimeout(persistTimer.current);
    };
  }, [history, historyLoaded, vaultUnavailable, toast]);

  const restore = (item: HistoryItem) => {
    const mergedForms: FormState = {
      ...DEFAULT_FORMS,
      ...item.forms,
      gs1: { ...DEFAULT_FORMS.gs1, ...(item.forms.gs1 ?? {}) },
    };
    const mergedStyle: StyleState = { ...DEFAULT_STYLE, ...item.style };
    const needsPro =
      item.type === "gs1" ||
      mergedStyle.frameStyle !== "none" ||
      mergedStyle.dotGain > 0;
    if (needsPro && studioMode !== "pro") {
      switchStudioMode("pro");
    }
    setWorkspace("single");
    setType(item.type);
    setForms(mergedForms);
    setStyle(mergedStyle);
    toast(
      "success",
      needsPro && studioMode !== "pro"
        ? "Build restored — switched to Print Pro so all controls are visible"
        : "Build restored from history",
    );
    document.getElementById("studio")?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth" });
  };

  const togglePin = (id: string) => {
    const result = togglePinHistory(history, id);
    if (result.limitReached) {
      toast("info", `Pin limit reached (max ${PINNED_MAX}) — unpin a build to pin another`);
      return;
    }
    setHistory(result.items);
  };

  const renameItem = (id: string, nextLabel: string) => {
    setHistory((h) => renameHistoryItem(h, id, nextLabel));
  };

  const removeItem = (id: string) => {
    const previous = history;
    const removed = history.find((x) => x.id === id);
    setHistory((h) => h.filter((x) => x.id !== id));
    if (removed) {
      toast("info", removed.pinned ? "Pinned build removed" : "Build removed from history", {
        label: "Undo",
        onClick: () => {
          setHistory(previous);
          toast("success", "Build restored to history");
        },
      });
    }
  };

  const clearAll = () => {
    const previousHistory = history;
    const { items, removedCount, keptCount } = clearUnpinnedHistory(history);
    setHistory(items);
    const undoAction =
      removedCount > 0
        ? {
            label: "Undo",
            onClick: () => {
              setHistory(previousHistory);
              toast("success", "Cleared history restored");
            },
          }
        : undefined;
    if (keptCount > 0) {
      if (removedCount === 0) {
        toast(
          "info",
          `No unpinned builds to clear — ${keptCount} pinned ${keptCount === 1 ? "build" : "builds"} kept`,
        );
      } else {
        toast(
          "info",
          `Cleared ${removedCount} unpinned ${removedCount === 1 ? "build" : "builds"} — ${keptCount} pinned kept`,
          undoAction,
        );
      }
    } else {
      toast("info", "History cleared", undoAction);
    }
  };

  const importHistory = (incoming: HistoryItem[]) => {
    if (incoming.length === 0) return;
    setHistory((prev) => {
      const seen = new Set(prev.map((item) => item.id));
      const merged = [...prev];
      for (const raw of incoming) {
        const mergedForms: FormState = {
          ...DEFAULT_FORMS,
          ...(raw.forms ?? {}),
          gs1: { ...DEFAULT_FORMS.gs1, ...(raw.forms?.gs1 ?? {}) },
        };
        const mergedStyle: StyleState = { ...DEFAULT_STYLE, ...(raw.style ?? {}) };
        const id = seen.has(raw.id) ? newHistoryId() : raw.id;
        seen.add(id);
        merged.push({
          ...raw,
          id,
          ts: typeof raw.ts === "number" ? raw.ts : Date.now(),
          forms: mergedForms,
          style: mergedStyle,
        });
      }
      return sortHistory(merged).slice(0, 40);
    });
    toast(
      "success",
      `Imported ${incoming.length} ${incoming.length === 1 ? "build" : "builds"} into local history`,
    );
  };

  const rawSlug = summarize(type, forms)
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const cleanSlug =
    rawSlug.length <= 28
      ? rawSlug
      : rawSlug.slice(0, 28).replace(/-[^-]*$/, "") || rawSlug.slice(0, 28);
  const filenameBase = `stitchcode-${type}-${cleanSlug || "code"}`;

  /* one-tap rescue: fix only the broken settings (logo sliders only when a logo exists,
     contrast & polarity against effective background/substrate, quiet zone, dot gain,
     inlay EC, and unreadable small PNG sizes) */
  const autoFix = () => {
    const before = style;
    setStyleState((s) => {
      const fixes: Partial<StyleState> = {};

      if (s.logo !== null) {
        fixes.logoFade = Math.max(s.logoFade, 0.35);
        fixes.logoBrightness = Math.max(s.logoBrightness, 1.35);
        fixes.logoContrast = Math.max(s.logoContrast, 1.3);
        if (s.logoMode === "inlay" && s.logoScale > 0.4) {
          fixes.logoScale = 0.4;
        }
        if (s.logoMode === "inlay" && s.ec !== "H") {
          fixes.ec = "H";
        }
      }

      if (s.margin < 4) {
        fixes.margin = 4;
      }

      if (s.dotGain > 0.08) {
        fixes.dotGain = 0.08;
      }

      if (verification.pngTooSmall) {
        fixes.exportPx = Math.max(512, Math.ceil(verification.minReadablePngPx / 64) * 64);
      }

      const effectiveBg = s.transparentBg ? getSubstrate(substrate).color : s.bg;
      if (contrastRatio(s.fg, effectiveBg) < 4.5 || luminance(s.fg) >= luminance(effectiveBg)) {
        fixes.fg = "#1c1c1a";
        if (s.transparentBg) {
          if (contrastRatio("#1c1c1a", effectiveBg) < 4.5) {
            fixes.transparentBg = false;
            fixes.bg = "#ffffff";
          }
        } else {
          fixes.bg = "#ffffff";
        }
      }

      return { ...s, ...fixes };
    });
    setAutoFixSnapshot(before);
    toast("info", "Applied scan-safe settings — checking again…", {
      label: "Undo",
      onClick: () => {
        setStyleState(before);
        setAutoFixSnapshot(null);
      },
    });
  };

  const undoAutoFix = () => {
    if (!autoFixSnapshot) return;
    setStyleState(autoFixSnapshot);
    setAutoFixSnapshot(null);
    toast("info", "Restored previous settings");
  };

  const isEmptyUntouched = useMemo(() => {
    if (isBatchMode) return false;
    switch (type) {
      case "url":
        return !forms.url.trim();
      case "text":
        return !forms.text.trim();
      case "wifi":
        return !forms.wifi.ssid.trim() && !forms.wifi.password.trim();
      case "vcard":
        return !Object.values(forms.vcard).some((v) => v.trim());
      case "email":
        return !forms.email.to.trim() && !forms.email.subject.trim() && !forms.email.body.trim();
      case "sms":
        return !forms.sms.number.trim() && !forms.sms.message.trim();
      case "phone":
        return !forms.phone.trim();
      case "gs1":
        return !forms.gs1.gtin.trim();
    }
  }, [isBatchMode, type, forms]);

  const jumpToStep1 = useCallback(() => {
    setMobileStep("content");
    window.requestAnimationFrame(() => {
      const target = document.getElementById(isBatchMode ? "batch" : "content");
      target?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
      const firstInput = target?.querySelector<HTMLElement>("input:not([type='hidden']), textarea");
      firstInput?.focus?.({ preventScroll: true });
    });
  }, [isBatchMode, reduced]);

  return (
    <>
      <CompactIntro
        studioMode={studioMode}
        onStudioModeChange={switchStudioMode}
        workspace={workspace}
        onWorkspaceChange={setWorkspace}
        canUndo={
          undoCounts.past > 0 ||
          committedSnap.type !== type ||
          committedSnap.forms !== forms ||
          committedSnap.style !== style
        }
        canRedo={undoCounts.future > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />
      <section id="studio" className="mx-auto max-w-6xl scroll-mt-24 px-5 pt-2 pb-12 sm:px-8">
        <div className="space-y-6">
          <div>
            <MobilePreviewBar
              matrix={activeMatrix}
              style={activeStyle}
              logoGrid={logoGrid}
              logoN={logoN}
              hasValidationErrors={activeValidationErrors.length > 0}
              isEmptyUntouched={isEmptyUntouched}
              verification={verification}
              activeStep={mobileStep}
              onSelectStep={setMobileStep}
              title={
                isBatchMode
                  ? batchPreview.hasRows
                    ? `Row ${batchPreview.rowIndex + 1} of ${batchPreview.totalRows} · ${batchPreview.filename}`
                    : "Sample row preview"
                  : "Live QR preview"
              }
              actionLabel={isBatchMode ? "See proof" : "See my QR"}
            />
            {/* On desktop (>=1024px) all 3 cards sit side-by-side; on phone/tablet (<1024px) the sticky 3-step tabs show the active step at 0px scroll! */}
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_436px]">
              <div className="min-w-0 space-y-6">
                <div
                  id="step-panel-content"
                  className={mobileStep === "content" ? "block" : "hidden lg:block"}
                >
                  {isBatchMode ? (
                    <Suspense
                      fallback={
                        <section
                          aria-busy="true"
                          className="rounded-[14px] border-[1.5px] border-ink bg-surface p-6 font-mono text-[12px] font-bold text-ink-muted shadow-brutal-sm"
                        >
                          Loading Batch CSV studio…
                        </section>
                      }
                    >
                      <LazyBatchPanel
                        style={style}
                        setStyle={setStyle}
                        rawText={batchRawText}
                        onRawTextChange={setBatchRawText}
                        sampleRowIndex={batchSampleIndex}
                        onSampleRowIndexChange={setBatchSampleIndex}
                        onPreviewChange={handleBatchPreviewChange}
                      />
                    </Suspense>
                  ) : (
                    <ContentForms
                      type={type}
                      setType={setType}
                      forms={forms}
                      patch={setForms}
                      validation={validation}
                      proMode={proMode}
                    />
                  )}
                </div>
                <div
                  id="step-panel-style"
                  className={mobileStep === "style" ? "block" : "hidden lg:block"}
                >
                  <StylePanel
                    style={style}
                    setStyle={setStyle}
                    mergePct={mergePct}
                    logoWarning={logoWarning}
                    inlaySafety={inlaySafety}
                    inlayClamped={inlayClamped}
                    proMode={proMode}
                    onSwitchToPro={() => switchStudioMode("pro")}
                  />
                </div>
              </div>
              <div className={`min-w-0 ${mobileStep === "preview" ? "block" : "hidden lg:block"}`}>
                <PreviewPanel
                  payload={activePayload}
                  matrix={activeMatrix}
                  style={activeStyle}
                  setStyle={setStyle}
                  filenameBase={
                    isBatchMode
                      ? batchPreview.hasRows
                        ? batchPreview.filename
                        : "stitchcode-batch-sample"
                      : filenameBase
                  }
                  logoGrid={logoGrid}
                  logoN={logoN}
                  inlaySafety={inlaySafety}
                  inlayClamped={inlayClamped}
                  validationErrors={activeValidationErrors}
                  onAutoFix={autoFix}
                  canUndoAutoFix={autoFixSnapshot !== null}
                  onUndoAutoFix={undoAutoFix}
                  onDismissAutoFix={() => setAutoFixSnapshot(null)}
                  onGoToStep1={jumpToStep1}
                  proMode={proMode}
                  substrate={substrate}
                  onSubstrateChange={setSubstrate}
                  verification={verification}
                  batchContext={
                    isBatchMode
                      ? {
                          hasRows: batchPreview.hasRows,
                          rowIndex: batchPreview.rowIndex,
                          totalRows: batchPreview.totalRows,
                          filename: batchPreview.filename,
                          captionOverride: batchPreview.captionOverride,
                          onSelectRow: setBatchSampleIndex,
                        }
                      : undefined
                  }
                />
              </div>
            </div>
          </div>
        </div>

      {/* Concise crawlable Print Pro summary in default Studio view */}
      {!proMode && (
        <Reveal className="mt-8">
          <aside
            aria-label="Print Pro capabilities"
            className="rounded-[12px] border-[1.5px] border-ink bg-surface p-5 shadow-brutal-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <Tele tone="accent" className="mb-2">
                  Print Pro · included offline
                </Tele>
                <h2 className="font-display text-[18px] font-black leading-tight tracking-tight text-ink">
                  Press-ready apparel, hangtag &amp; batch tools
                </h2>
                <p className="mt-1 max-w-2xl text-[12.5px] font-medium leading-relaxed text-ink-muted">
                  Switch to Print Pro whenever you need B2B prepress controls — everything stays 100%
                  offline in your browser.
                </p>
              </div>
              <Pill
                variant="dark"
                className="shrink-0"
                onClick={() => {
                  switchStudioMode("pro");
                  toast("success", "Print Pro enabled — PDF, EPS, CMYK & Batch CSV unlocked");
                  document
                    .getElementById("studio")
                    ?.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth" });
                }}
              >
                Switch to Print Pro
              </Pill>
            </div>
            <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {PRINT_PRO_CAPABILITIES.map((cap) => (
                <li
                  key={cap.id}
                  className="rounded-[9px] border border-line bg-surface2/60 px-3 py-2.5"
                >
                  <span className="block font-mono text-[10.5px] font-bold uppercase tracking-[0.06em] text-ink">
                    {cap.studioSummaryTitle ?? cap.title}
                  </span>
                  <span className="mt-1 block text-[11.5px] font-medium leading-snug text-ink-muted">
                    {cap.studioSummaryDetail ?? cap.summary}
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        </Reveal>
      )}

      {/* vault locked — unlock prompt + wipe recovery escape hatch */}
      {vaultLocked && (
        <Reveal className="mt-10">
          <div className="rounded-[12px] border-[1.5px] border-ink bg-surface p-5 shadow-brutal-sm">
            <h2 className="flex items-center gap-2 font-display text-[17px] font-black tracking-tight text-ink">
              <Lock size={16} className="text-accent2" /> Your saved builds are locked
            </h2>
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
                type="text"
                name="username"
                autoComplete="username"
                defaultValue="stitchcode-local-vault"
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
              />
              <input
                id="vault-unlock-passphrase"
                name="unlockPassphrase"
                type="password"
                value={unlockInput}
                onChange={(e) => setUnlockInput(e.target.value)}
                placeholder="Your passphrase"
                aria-label="History passphrase"
                autoComplete="current-password"
                className="h-9 min-w-[220px] flex-1 rounded-full border-[1.5px] border-ink bg-surface2 px-4 text-[13px] font-medium text-ink placeholder:text-ink-muted focus:shadow-brutal-sm"
              />
              <button
                type="submit"
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-active-bg px-4 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-active-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
              >
                <Lock size={12} /> Unlock
              </button>
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/60 pt-3">
              {confirmWipeVault ? (
                <>
                  <span className="text-[11.5px] font-bold text-danger">
                    Permanently erase all locked history on this device?
                  </span>
                  <button
                    type="button"
                    onClick={onResetLockedVault}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-danger bg-danger px-3 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-white"
                  >
                    <Trash2 size={11} aria-hidden="true" /> Yes, wipe &amp; reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWipeVault(false)}
                    className="inline-flex h-8 cursor-pointer items-center rounded-full border border-line bg-surface px-3 font-mono text-[10px] font-bold text-ink"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmWipeVault(true)}
                  className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 font-mono text-[10.5px] font-bold text-ink-muted underline decoration-dotted underline-offset-4 hover:text-danger"
                >
                  Forgot passphrase? Wipe &amp; reset vault
                </button>
              )}
            </div>
          </div>
        </Reveal>
      )}

      {/* history */}
      {!vaultLocked && (
        <RecentBuilds
          history={history}
          onRestore={restore}
          onTogglePin={togglePin}
          onRename={renameItem}
          onRemove={removeItem}
          onClearAll={clearAll}
          onImportHistory={importHistory}
          hasPassphrase={hasPassphrase}
          vaultUnavailable={vaultUnavailable}
        />
      )}

      {/* history privacy controls — hidden gracefully when private mode blocks storage */}
      {historyLoaded && !vaultLocked && !vaultUnavailable && (
        <details className="mt-4 rounded-[12px] border-[1.5px] border-line bg-surface2/40">
          <summary className="flex min-h-[44px] cursor-pointer select-none items-center gap-2 px-5 py-3.5 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-ink-muted">
            <Lock size={12} className="shrink-0" />
            {hasPassphrase
              ? "History is passphrase-protected on this device"
              : "Protect your history with a passphrase"}
          </summary>
          <div className="max-w-2xl px-5 pb-4">
            <p className="text-[12.5px] font-medium leading-relaxed text-ink-muted">
              {hasPassphrase ? (
                <>
                  Saved builds are locked with your passphrase — without it they can&apos;t be read,
                  on this device or any other. It cannot be recovered or reset; if you forget it,
                  the locked history is gone for good.
                </>
              ) : (
                <>
                  Right now saved builds are only stored for quick local access on this browser
                  profile. Adding a passphrase scrambles them privately on your device with
                  bank-grade encryption. It cannot be recovered if forgotten.
                </>
              )}
            </p>
            {hasPassphrase ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onLockNow}
                  className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-active-bg px-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-active-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
                >
                  <Lock size={11} aria-hidden="true" /> Lock now
                </button>
                {confirmRemovePass ? (
                  <>
                    <button
                      type="button"
                      onClick={onRemovePassphrase}
                      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-danger bg-danger px-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-white"
                    >
                      Confirm remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRemovePass(false)}
                      className="flex h-8 cursor-pointer items-center rounded-full border border-line bg-surface px-3 font-mono text-[10.5px] font-bold text-ink"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmRemovePass(true)}
                    className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
                  >
                    Remove passphrase
                  </button>
                )}
              </div>
            ) : (
              <form
                className="mt-3 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSetPassphrase();
                }}
              >
                <input
                  type="text"
                  name="username"
                  autoComplete="username"
                  defaultValue="stitchcode-local-vault"
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                />
                <input
                  id="vault-new-passphrase"
                  name="newPassphrase"
                  type="password"
                  value={passInput}
                  onChange={(e) => setPassInput(e.target.value)}
                  placeholder={`New passphrase (${PASSPHRASE_MIN}+ chars)`}
                  aria-label="New history passphrase"
                  autoComplete="new-password"
                  minLength={PASSPHRASE_MIN}
                  className="h-9 min-w-[200px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-4 text-[13px] font-medium text-ink placeholder:text-ink-muted focus:shadow-brutal-sm"
                />
                <input
                  id="vault-confirm-passphrase"
                  name="confirmPassphrase"
                  type="password"
                  value={passConfirmInput}
                  onChange={(e) => setPassConfirmInput(e.target.value)}
                  placeholder="Confirm passphrase"
                  aria-label="Confirm history passphrase"
                  autoComplete="new-password"
                  minLength={PASSPHRASE_MIN}
                  className="h-9 min-w-[180px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-4 text-[13px] font-medium text-ink placeholder:text-ink-muted focus:shadow-brutal-sm"
                />
                <button
                  type="submit"
                  className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-active-bg px-4 font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-active-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
                >
                  <Lock size={12} /> Protect
                </button>
              </form>
            )}
          </div>
        </details>
      )}
    </section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Footer — semantic chrome tokens (deep obsidian in dark mode!)       */
/* ------------------------------------------------------------------ */
function Footer() {
  const includeAiManifests = !isElectronAppProtocol(
    typeof window !== "undefined" ? window.location.protocol : undefined,
  );
  const footerLinks = buildFooterLinks(SITE_URL, { includeAiManifests });
  const entityLinks = footerLinks.filter((link) => link.group === "entity");
  const docLinks = footerLinks.filter((link) => link.group === "docs");

  return (
    <footer className="border-t-[1.5px] border-chrome-border bg-chrome text-chrome-ink">
      <div aria-hidden className="footer-module-strip" />
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[8px] border-[1.5px] border-chrome-border bg-chrome-ink text-chrome">
              <QrCode size={16} />
            </span>
            <div>
              <span className="block font-display text-[15px] font-black tracking-tight">
                RUN <span className="text-info-inv">STITCH</span>CODE
              </span>
              <span className="block font-mono text-micro font-bold uppercase tracking-[0.24em] text-chrome-muted">
                built local-first
              </span>
            </div>
          </div>
          <p className="max-w-[380px] text-[12.5px] font-semibold leading-relaxed text-chrome-muted">
            Everything is generated right in your browser.
            <span className="text-info-inv"> Nothing you create ever leaves this device.</span>
          </p>
          <div className="flex gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-chrome-border px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-chrome-ink/90">
              ✓ no trackers
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-chrome-border px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-chrome-ink/90">
              ✓ no cloud
            </span>
          </div>
        </div>
        <nav
          aria-label="Publisher and documentation"
          className="mt-6 flex flex-col items-start justify-between gap-3 border-t border-chrome-border pt-4 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] sm:flex-row sm:items-center"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {entityLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel={link.rel}
                className="inline-flex min-h-[32px] items-center text-chrome-ink/85 transition-colors hover:text-info-inv"
              >
                {link.label}
              </a>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {docLinks.map((link) => (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel={link.rel}
                className="inline-flex min-h-[32px] items-center text-chrome-ink/85 transition-colors hover:text-info-inv"
              >
                {link.label}
              </a>
            ))}
          </div>
        </nav>
      </div>
    </footer>
  );
}
