import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import DOMPurify from "dompurify";
import {
  Download,
  Image as ImageIcon,
  Copy,
  ScanLine,
  Gauge,
  Printer,
  Sparkles,
  Share2,
  Search,
  ChevronDown,
  ChevronUp,
  ArrowDown,
} from "lucide-react";
import type { QRMatrix } from "../lib/qr";
import { renderSVG } from "../lib/qr";
import { toRenderOptions, type StyleState } from "../lib/style";
import { SUBSTRATES, useQrPreview, type QrPreviewState } from "../lib/useQrPreview";
import { IndustrialCard, PassFail, Pill, SpecCell, Tele } from "./ui";

const LOUPE_ZOOM = 3.2;

/* ------------------------------------------------------------------ */
/* Compact sticky preview summary bar for viewports below lg           */
/* ------------------------------------------------------------------ */
export function MobilePreviewBar({
  matrix,
  preview,
  validationErrors,
  onAutoFix,
}: {
  matrix: QRMatrix | null;
  preview: QrPreviewState;
  validationErrors?: string[];
  onAutoFix?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const statusTone = !matrix
    ? "neutral"
    : preview.verified
      ? "ok"
      : preview.decode?.status === "testing"
        ? "neutral"
        : "warn";

  const statusText = !matrix
    ? "needs input"
    : preview.verified
      ? "✓ ready to scan"
      : preview.decode?.status === "testing"
        ? "scanning…"
        : `${preview.totalPassed}/${preview.totalChecks} checks`;

  return (
    <div className="sticky top-[62px] z-30 mb-4 lg:hidden">
      <div className="overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-surface shadow-brutal-sm">
        <div
          className="h-[4px] w-full"
          style={{ background: preview.verified ? "var(--t-ok)" : "var(--t-accent)" }}
        />
        <div className="flex items-center justify-between gap-2.5 px-3 py-2">
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="mobile-preview-drawer"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[8px] border-[1.5px] border-ink bg-white p-1">
              {matrix ? (
                <div
                  className="qr-live w-full"
                  dangerouslySetInnerHTML={{ __html: preview.printed }}
                />
              ) : (
                <ScanLine size={18} className="text-accent2" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="pulse-dot h-1.5 w-1.5 shrink-0 rounded-full bg-ok" />
                <span className="truncate font-display text-[13px] font-black tracking-tight text-ink">
                  Live QR preview
                </span>
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                <Tele tone={statusTone} className="!px-1.5 !py-[1px] !text-[9px]">
                  {statusText}
                </Tele>
              </div>
            </div>
          </button>

          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="mobile-preview-drawer"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-3 py-1.5 font-mono text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm"
          >
            {expanded ? "Hide" : "Export"}
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {expanded && (
          <div
            id="mobile-preview-drawer"
            className="space-y-3 border-t-[1.5px] border-line bg-surface2/45 p-3.5"
          >
            <div
              className={`flex items-center justify-center rounded-[10px] border-[1.5px] border-ink p-3 ${preview.sub.cls}`}
            >
              {matrix ? (
                <div
                  className="qr-live w-full max-w-[180px]"
                  dangerouslySetInnerHTML={{ __html: preview.printed }}
                />
              ) : (
                <div className="py-4 text-center">
                  <p className="text-[12px] font-bold text-ink-dim">
                    {validationErrors && validationErrors.length > 0
                      ? validationErrors[0]
                      : "Enter content above to generate your QR code."}
                  </p>
                </div>
              )}
            </div>

            {preview.decode?.status === "fail" && onAutoFix && (
              <div className="flex items-center justify-between gap-2 rounded-[10px] border border-danger/40 bg-danger/10 px-3 py-2">
                <p className="text-[11px] font-bold text-danger">
                  Scan test failed — adjust settings or auto-fix.
                </p>
                <button
                  type="button"
                  onClick={onAutoFix}
                  className="flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm"
                >
                  <Sparkles size={11} /> Fix it for me
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Pill onClick={preview.onDownloadPng} disabled={!matrix} className="!px-3 !py-2 !text-[11px]">
                <Download size={13} /> Save image
              </Pill>
              <Pill
                variant="dark"
                onClick={preview.onDownloadSvg}
                disabled={!matrix}
                className="!px-3 !py-2 !text-[11px]"
              >
                <ImageIcon size={13} /> Save SVG
              </Pill>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={preview.onCopy}
                  disabled={!matrix}
                  title="Copy to clipboard"
                  className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-surface px-2.5 py-1 text-[10.5px] font-extrabold text-ink disabled:opacity-40"
                >
                  <Copy size={12} /> Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    preview.setSheet(true);
                  }}
                  disabled={!matrix}
                  className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-surface px-2.5 py-1 text-[10.5px] font-extrabold text-ink disabled:opacity-40"
                >
                  <Printer size={12} /> Print
                </button>
              </div>
              <a
                href="#preview"
                onClick={() => setExpanded(false)}
                className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-accent2 hover:underline"
              >
                Full checks <ArrowDown size={11} />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PreviewPanel({
  payload,
  matrix,
  style,
  filenameBase,
  logoGrid,
  logoN,
  onAutoFix,
  validationErrors,
  preview: externalPreview,
}: {
  payload: string;
  matrix: QRMatrix | null;
  style: StyleState;
  filenameBase: string;
  logoGrid: Uint8Array | null;
  logoN: number;
  /** blocking problems with the current payload (already EC-aware) */
  validationErrors?: string[];
  /** applies safer picture settings when the decode test fails */
  onAutoFix?: () => void;
  /** optional shared preview state from Workbench to avoid duplicate decode loops */
  preview?: QrPreviewState;
}) {
  const internalPreview = useQrPreview({
    payload,
    matrix,
    style,
    filenameBase,
    logoGrid,
    logoN,
    enabled: !externalPreview,
  });
  const p = externalPreview ?? internalPreview;

  /* print-shop loupe: magnify the squares under the cursor or via tap-to-zoom toggle */
  const [loupeOn, setLoupeOn] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number; w: number } | null>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const lensRaf = useRef(0);
  const finePointer = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches,
    [],
  );
  const positionLens = (el: HTMLDivElement, clientX: number, clientY: number) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    const y = Math.max(0, Math.min(r.height, clientY - r.top));
    cancelAnimationFrame(lensRaf.current);
    lensRaf.current = requestAnimationFrame(() => setLens({ x, y, w: r.width }));
  };
  const onScopeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn) return;
    positionLens(e.currentTarget, e.clientX, e.clientY);
  };
  const onScopeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn && !(finePointer && e.pointerType === "mouse")) return;
    positionLens(e.currentTarget, e.clientX, e.clientY);
  };
  const onScopeLeave = () => {
    if (loupeOn) return;
    cancelAnimationFrame(lensRaf.current);
    setLens(null);
  };
  const onToggleLoupe = () => {
    if (loupeOn) {
      cancelAnimationFrame(lensRaf.current);
      setLoupeOn(false);
      setLens(null);
      return;
    }
    setLoupeOn(true);
    const el = scopeRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      const w = r.width || 240;
      const h = r.height || w;
      setLens({ x: w / 2, y: h / 2, w });
    } else {
      setLens({ x: 120, y: 120, w: 240 });
    }
  };

  return (
    <div className="space-y-4 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-92px)] lg:overflow-y-auto lg:pr-0.5">
      <IndustrialCard id="preview" stripe={p.verified ? "var(--t-ok)" : "var(--t-accent)"}>
        {/* header strip */}
        <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="pulse-dot h-2 w-2 rounded-full bg-ok" />
            <h2 className="font-display text-[15px] font-black tracking-tight text-ink">
              03 · Your QR code
            </h2>
          </div>
          {matrix && p.verified && <Tele tone="ok">✓ ready to scan</Tele>}
          {matrix && !p.verified && <Tele tone="warn">check the notes below</Tele>}
        </div>

        {/* substrate selector */}
        <div className="px-4 pt-3">
          <div aria-label="See it on surface" className="flex flex-wrap items-center gap-1.5">
            {SUBSTRATES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={p.substrate === s.id}
                onClick={() => p.setSubstrate(s.id)}
                className={`flex min-h-[28px] items-center gap-1 rounded-full border-[1.5px] py-0.5 pl-1 pr-2 text-[10px] font-extrabold transition-all ${
                  p.substrate === s.id
                    ? "border-ink bg-ink text-bg shadow-brutal-accent"
                    : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                }`}
              >
                <span className={`h-3.5 w-3.5 rounded-full border border-ink/40 ${s.cls}`} />
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* QR viewport on substrate */}
        <div
          className={`scan-sweep relative mx-4 mt-2.5 flex flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-ink px-4 pb-4 pt-2.5 ${p.sub.cls}`}
        >
          <div className="relative z-[2] mb-2 flex w-full items-center justify-between gap-2">
            <span className="-rotate-1 border border-ink/25 bg-surface/90 px-2 py-[2px] font-mono text-[8px] font-bold uppercase tracking-[0.16em] text-ink-dim">
              on {p.sub.label.toLowerCase()} · {p.sub.finish}
            </span>
            {matrix && (
              <button
                type="button"
                aria-pressed={loupeOn}
                aria-label={loupeOn ? "Turn off QR magnifier" : "Magnify QR code"}
                onClick={onToggleLoupe}
                className={`inline-flex min-h-[28px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                  loupeOn
                    ? "border-ink bg-ink text-bg shadow-brutal-accent"
                    : "border-ink bg-surface/95 text-ink hover:bg-ink hover:text-bg"
                }`}
              >
                <Search size={12} aria-hidden="true" />
                Magnify
              </button>
            )}
          </div>
          {matrix ? (
            <div className="relative w-full max-w-[232px]">
              <div
                ref={scopeRef}
                key={`${payload}:${style.fg}:${style.bg}:${style.margin}:${style.dotStyle}:${style.cornerStyle}:${style.ec}:${style.logoMode}:${style.logoScale}:${style.logoThreshold}:${style.logoBrightness}:${style.logoContrast}:${style.logoFade}:${style.logoEdge}:${logoN}`}
                role="img"
                aria-label={`Live QR code preview on ${p.sub.label.toLowerCase()} ${p.sub.finish} for ${payload.length > 80 ? `${payload.slice(0, 77)}…` : payload}`}
                className={`qr-pop qr-live ${loupeOn ? "touch-none cursor-crosshair" : ""}`}
                dangerouslySetInnerHTML={{ __html: p.printed }}
                onPointerDown={onScopeDown}
                onPointerMove={onScopeMove}
                onPointerLeave={onScopeLeave}
              />
              {lens && (
                <div
                  data-testid="qr-loupe-lens"
                  className="pointer-events-none absolute z-20 h-[132px] w-[132px] overflow-hidden rounded-full border-[1.5px] border-ink shadow-brutal"
                  style={{ left: lens.x - 66, top: lens.y - 66, background: p.sub.color }}
                  aria-hidden
                >
                  <div
                    className="qr-live absolute"
                    style={{
                      width: lens.w * LOUPE_ZOOM,
                      left: 66 - lens.x * LOUPE_ZOOM,
                      top: 66 - lens.y * LOUPE_ZOOM,
                    }}
                    dangerouslySetInnerHTML={{ __html: p.printed }}
                  />
                  <span className="absolute left-1/2 top-1/2 h-[15px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                  <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[15px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                </div>
              )}
              {loupeOn ? (
                <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                  tap or drag to move
                </span>
              ) : (
                finePointer &&
                !lens && (
                  <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                    hover to magnify
                  </span>
                )
              )}
            </div>
          ) : (
            <div className="flex aspect-square w-full max-w-[232px] flex-col items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-dashed border-ink/30 bg-surface/70 text-center backdrop-blur-[1px]">
              <ScanLine size={26} className="text-accent2" />
              {validationErrors && validationErrors.length > 0 ? (
                <div className="flex flex-col items-center gap-1 px-6" role="alert">
                  {validationErrors.slice(0, 2).map((e) => (
                    <p key={e} className="text-[12.5px] font-bold text-ink-dim">
                      {e}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="px-6 text-[12.5px] font-bold text-ink-dim">
                  {payload
                    ? "That's too much to fit! Shorten what you're sharing, or turn the Safety level down a little."
                    : "Fill in the form and your code appears here instantly."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* immediate auto-fix banner when decode test fails */}
        {p.decode?.status === "fail" && onAutoFix && (
          <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-[10px] border border-danger/40 bg-danger/10 px-3 py-2">
            <p className="text-[11px] font-bold text-danger">
              It won't scan — try more Fade, or make the picture smaller
            </p>
            <button
              type="button"
              onClick={onAutoFix}
              className="flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.04] active:scale-95"
            >
              <Sparkles size={11} /> Fix it for me
            </button>
          </div>
        )}

        {/* primary export actions — always above the fold on desktop */}
        <div className="px-4 pb-3 pt-3">
          <div className="grid grid-cols-2 gap-2">
            <Pill onClick={p.onDownloadPng} disabled={!matrix} className="!px-3.5 !py-2 !text-[12px]">
              <Download size={14} aria-hidden="true" /> Save image
            </Pill>
            <Pill
              variant="dark"
              onClick={p.onDownloadSvg}
              disabled={!matrix}
              className="!px-3.5 !py-2 !text-[12px]"
            >
              <ImageIcon size={14} /> Save SVG
            </Pill>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Pill
              variant="ghost"
              onClick={p.onCopy}
              disabled={!matrix}
              title="Copy to clipboard"
              aria-label="Copy QR code to clipboard"
              className="flex-1 !px-3 !py-1.5 !text-[11px]"
            >
              <Copy size={13} aria-hidden="true" /> Copy
            </Pill>
            {p.canShare && (
              <Pill
                variant="ghost"
                onClick={p.onShare}
                disabled={!matrix}
                title="Send to a friend"
                aria-label="Share QR code"
                className="!px-3 !py-1.5 !text-[11px]"
              >
                <Share2 size={13} aria-hidden="true" />
              </Pill>
            )}
            <Pill
              variant="ghost"
              onClick={() => p.setSheet(true)}
              disabled={!matrix}
              title="Open a ready-to-print sheet"
              aria-label="Print QR code"
              className="flex-1 !px-3 !py-1.5 !text-[11px]"
            >
              <Printer size={13} aria-hidden="true" /> Print it
            </Pill>
          </div>
          {matrix && (
            <p className="mt-2 flex items-center justify-between text-[10.5px] font-semibold text-ink-muted">
              <span>
                Prints about <span className="font-bold text-ink-dim">{p.printCm} cm</span> wide
              </span>
              <span className={Number(p.printCm) < 2 ? "font-bold text-danger" : "font-bold text-ok"}>
                {Number(p.printCm) < 2 ? "too small — make it bigger" : "big enough to scan ✓"}
              </span>
            </p>
          )}
        </div>

        {/* collapsible scan-safety report & print specs so primary exports fit cleanly in 1280x800 */}
        {matrix && (
          <details
            aria-live="polite"
            className="group border-t-[1.5px] border-line bg-surface2/35"
          >
            <summary className="flex cursor-pointer select-none items-center justify-between gap-2 px-4 py-2.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-ink-dim hover:text-ink">
              <span className="flex items-center gap-1.5">
                <Gauge size={12} className="text-accent2" />
                <span>Scan checks</span>
                <span>&amp; specs</span>
              </span>
              <span className="flex items-center gap-2">
                <span
                  className={`font-mono text-[11px] font-bold ${
                    p.totalPassed === p.totalChecks
                      ? "text-ok"
                      : p.totalPassed >= p.totalChecks / 2
                        ? "text-warn"
                        : "text-danger"
                  }`}
                >
                  {p.totalPassed}/{p.totalChecks}
                </span>
                <ChevronDown
                  size={13}
                  className="text-ink-muted transition-transform group-open:rotate-180"
                />
              </span>
            </summary>

            <div className="space-y-3 border-t border-line-soft px-4 pb-4 pt-3">
              {/* 2×2 spec grid */}
              <div className="grid grid-cols-2 gap-2">
                <SpecCell
                  label="Size when saved"
                  value={`${style.exportPx} px`}
                  hint={`prints about ${p.printCm} cm wide`}
                />
                <SpecCell
                  label="Each tiny square"
                  value={`${p.modulePx.toFixed(1)} px`}
                  hint="this small on a screen"
                />
                <SpecCell
                  label="Stands out on"
                  value={`${p.subContrast.toFixed(0)}:1`}
                  tone={p.subContrast >= 4.5 ? "ok" : p.subContrast >= 3 ? "warn" : "danger"}
                  hint={
                    p.subContrast >= 4.5
                      ? `${p.sub.label.toLowerCase()} ✓`
                      : `${p.sub.label.toLowerCase()} — a bit faint`
                  }
                />
                <SpecCell
                  label="Blank border"
                  value={`${style.margin} squares`}
                  tone={style.margin >= 4 ? "ok" : "danger"}
                  hint={style.margin >= 4 ? "plenty of space ✓" : "needs at least 4"}
                />
              </div>

              {/* scan-safety report */}
              <div className="overflow-hidden rounded-[12px] border-[1.5px] border-line">
                <ul className="divide-y divide-line-soft bg-surface">
                  {/* real decode test — we actually scan the rendered code back */}
                  {p.decode && (
                    <li className="flex items-center gap-3 bg-surface2/40 px-3.5 py-2">
                      {p.decode.status === "testing" ? (
                        <span className="pulse-dot h-2 w-2 shrink-0 rounded-full bg-warn" />
                      ) : (
                        <PassFail pass={p.decode.status === "pass"}>
                          {p.decode.status === "pass"
                            ? "pass"
                            : p.decode.status === "error"
                              ? "n/a"
                              : "risk"}
                        </PassFail>
                      )}
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-[12px] font-bold text-ink">
                          <ScanLine size={12} className="text-accent2" /> We scanned it for you
                        </p>
                        <p className="truncate text-[11px] font-medium text-ink-muted">
                          {p.decode.status === "testing"
                            ? "Scanning your code…"
                            : p.decode.status === "pass"
                              ? `It works! A phone camera can read it ✓${p.decode.ms ? ` (${p.decode.ms}ms)` : ""}`
                              : p.decode.status === "error"
                                ? "Couldn't run the scan test in this browser"
                                : "It won't scan — try more Fade, or make the picture smaller"}
                        </p>
                      </div>
                      {p.decode.status === "fail" && onAutoFix && (
                        <button
                          type="button"
                          onClick={onAutoFix}
                          className="ml-auto flex shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.04] active:scale-95"
                        >
                          <Sparkles size={11} /> Fix it for me
                        </button>
                      )}
                    </li>
                  )}
                  {p.checks.map((c) => (
                    <li key={c.label} className="flex items-center gap-3 px-3.5 py-2">
                      <PassFail pass={c.pass}>{c.pass ? "pass" : "risk"}</PassFail>
                      <div className="min-w-0">
                        <p className="text-[12px] font-bold text-ink">{c.label}</p>
                        <p className="truncate text-[11px] font-medium text-ink-muted">{c.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </details>
        )}
      </IndustrialCard>

      {matrix && (
        <PrintSheet
          open={p.sheet}
          onOpenChange={p.setSheet}
          matrix={matrix}
          style={style}
          payload={payload}
          logoGrid={logoGrid}
          logoN={logoN}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Print proof sheet — portal'd so only the paper reaches the printer  */
/* ------------------------------------------------------------------ */
const TICKS = [
  "-top-2 -left-2 border-t border-l",
  "-top-2 -right-2 border-t border-r",
  "-bottom-2 -left-2 border-b border-l",
  "-bottom-2 -right-2 border-b border-r",
];

function PrintSheet({
  open,
  onOpenChange,
  matrix,
  style,
  payload,
  logoGrid,
  logoN,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matrix: QRMatrix;
  style: StyleState;
  payload: string;
  logoGrid: Uint8Array | null;
  logoN: number;
}) {
  const cm = ((style.exportPx / 300) * 2.54).toFixed(1);
  /* print exports always carry the 4-module quiet zone; sanitized like
     every other innerHTML sink (the esc() pass in the renderer is layer 1) */
  const svg = DOMPurify.sanitize(
    renderSVG(
      matrix,
      { ...toRenderOptions(style, logoGrid, logoN), margin: Math.max(4, style.margin) },
      640,
    ),
    { USE_PROFILES: { svg: true, svgFilters: true } },
  );
  const date = new Date().toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const excerpt = payload.length > 64 ? `${payload.slice(0, 61)}…` : payload;

  useEffect(() => {
    const after = () => onOpenChange(false);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("afterprint", after);
    };
  }, [onOpenChange]);

  const framed = (width: string, key: string) => (
    <div className="relative" key={key}>
      {TICKS.map((t) => (
        <span key={t} className={`pointer-events-none absolute h-3.5 w-3.5 border-neutral-400 ${t}`} />
      ))}
      <div className="qr-live" style={{ width }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );

  /* Radix Dialog: real focus trap + focus restore + Escape handling */
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="print-overlay fixed inset-0 z-[100] bg-ink/70 backdrop-blur-[2px]" />
        <RadixDialog.Content className="fixed inset-0 z-[100] overflow-y-auto px-4 py-10 focus-visible:outline-none">
          <RadixDialog.Title className="sr-only">Print proof sheet</RadixDialog.Title>
          <RadixDialog.Description className="sr-only">
            Paper-size proof of your QR code with a minimum-size scan check.
          </RadixDialog.Description>
          <div className="print-toolbar sticky top-4 z-10 mx-auto mb-6 flex w-fit items-center gap-2 rounded-full border-[1.5px] border-bg/30 bg-ink px-2 py-2 shadow-brutal-accent">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-accent-ink transition-transform hover:scale-[1.03] active:scale-95"
            >
              <Printer size={14} /> Print this sheet
            </button>
            <RadixDialog.Close
              type="button"
              className="rounded-full px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-bg/80 transition-colors hover:text-bg"
            >
              Close
            </RadixDialog.Close>
          </div>

          <div className="print-paper mx-auto w-full max-w-[620px] border-[1.5px] border-ink bg-white text-neutral-900 shadow-brutal-accent">
            <div className="p-10">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-display text-[20px] font-black leading-none tracking-tight">
                    RUN STITCHCODE
                  </p>
                  <p className="mt-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.28em] text-neutral-500">
                    Print proof
                  </p>
                </div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">{date}</p>
              </div>
              <div className="mt-4 border-t-2 border-neutral-900" />

              <div className="flex justify-center py-10">{framed(`${cm}cm`, "main")}</div>
              <p className="text-center font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-500">
                {cm} × {cm} cm — your chosen size
              </p>

              <div className="mt-9 grid grid-cols-[auto_1fr] items-center gap-6 border-t border-dashed border-neutral-300 pt-7">
                {framed("2cm", "min")}
                <div>
                  <p className="font-display text-[13px] font-black uppercase tracking-tight">
                    Minimum check — 2.0 cm
                  </p>
                  <p className="mt-1 text-[12px] font-medium leading-relaxed text-neutral-600">
                    Scan this small copy from about 25 cm away. If it reads, the code is print-safe at
                    every size above it.
                  </p>
                </div>
              </div>

              <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-3 border-t-2 border-neutral-900 pt-4 sm:grid-cols-4">
                <Meta
                  label="Code colour"
                  value={
                    <span className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-3 w-3 rounded-[3px] border border-neutral-400"
                        style={{ background: style.fg }}
                      />
                      {style.fg}
                    </span>
                  }
                />
                <Meta label="Safety" value={`Level ${style.ec}`} />
                <Meta label="Blank border" value={`${style.margin} squares`} />
                <Meta label="Content" value={excerpt} />
              </div>

              <div className="mt-8 flex items-center justify-between gap-3 font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-neutral-600">
                <span>Print at 100% scale — never “fit to page”</span>
                <span>generated locally · nothing sent</span>
              </div>
            </div>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-mono text-[8.5px] font-bold uppercase tracking-[0.18em] text-neutral-600">
        {label}
      </p>
      <p className="mt-0.5 truncate font-mono text-[11px] font-bold text-neutral-800">{value}</p>
    </div>
  );
}
