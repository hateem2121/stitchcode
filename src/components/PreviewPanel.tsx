import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dialog as RadixDialog } from "radix-ui";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import {
  Download,
  Image as ImageIcon,
  Copy,
  ScanLine,
  Layers,
  Gauge,
  Printer,
  Sparkles,
  Share2,
  Search,
  FileText,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  TriangleAlert,
} from "lucide-react";
import type { QRMatrix } from "../lib/qr";
import {
  canvasToBlob,
  downloadBlob,
  renderCanvas,
  renderSVG,
} from "../lib/qr";
import { renderPDFCompressed } from "../lib/pdf";
import { renderEPS } from "../lib/eps";
import {
  clampExportPx,
  clampPrintWidthMm,
  exportMargin,
  MAX_PRINT_WIDTH_MM,
  MIN_PRINT_WIDTH_MM,
  toExportRenderOptions,
  toRenderOptions,
  type StyleState,
} from "../lib/style";
import { type InlaySafety } from "../lib/qrSafety";
import {
  SUBSTRATES,
  useScanVerification,
  type ScanVerification,
  type SubstrateId,
} from "../lib/useScanVerification";
import { ClampedNumberInput, IndustrialCard, PassFail, Pill, SpecCell, Tele, useToast } from "./ui";

const LOUPE_ZOOM = 3.2;
const LOUPE_SIZE = 132;
const LOUPE_RADIUS = LOUPE_SIZE / 2;
const LOUPE_VIEWPORT_MARGIN = 8;
const LOUPE_TOUCH_OFFSET_Y = 76;
const LOUPE_KEY_STEP = 12;
const LOUPE_KEY_STEP_FAST = 24;

type LensState = {
  x: number;
  y: number;
  w: number;
  fixedX: number;
  fixedY: number;
  isTouch: boolean;
  outOfView: boolean;
};

function computeFixedLensPosition(
  anchorX: number,
  anchorY: number,
  isTouch: boolean,
  viewportWidth: number,
  viewportHeight: number,
): { fixedX: number; fixedY: number } {
  const maxLeft = Math.max(LOUPE_VIEWPORT_MARGIN, viewportWidth - LOUPE_SIZE - LOUPE_VIEWPORT_MARGIN);
  const maxTop = Math.max(LOUPE_VIEWPORT_MARGIN, viewportHeight - LOUPE_SIZE - LOUPE_VIEWPORT_MARGIN);

  const rawLeft = anchorX - LOUPE_RADIUS;
  let rawTop = anchorY - LOUPE_RADIUS;
  if (isTouch) {
    const liftedTop = anchorY - LOUPE_TOUCH_OFFSET_Y - LOUPE_RADIUS;
    rawTop =
      liftedTop < LOUPE_VIEWPORT_MARGIN
        ? anchorY + LOUPE_TOUCH_OFFSET_Y - LOUPE_RADIUS
        : liftedTop;
  }

  return {
    fixedX: Math.max(LOUPE_VIEWPORT_MARGIN, Math.min(maxLeft, rawLeft)),
    fixedY: Math.max(LOUPE_VIEWPORT_MARGIN, Math.min(maxTop, rawTop)),
  };
}

export interface BatchPreviewContext {
  hasRows: boolean;
  rowIndex: number;
  totalRows: number;
  filename: string;
  captionOverride: string;
  onSelectRow: (index: number) => void;
}

export function PreviewPanel({
  payload,
  matrix,
  style,
  setStyle,
  filenameBase,
  logoGrid,
  logoN,
  inlaySafety,
  inlayClamped,
  onAutoFix,
  validationErrors,
  proMode = false,
  substrate: externalSubstrate,
  onSubstrateChange,
  verification: externalVerification,
  batchContext,
}: {
  payload: string;
  matrix: QRMatrix | null;
  style: StyleState;
  setStyle?: (fn: (s: StyleState) => StyleState) => void;
  filenameBase: string;
  logoGrid: Uint8Array | null;
  logoN: number;
  /** per-Reed-Solomon-block assessment in inlay mode */
  inlaySafety?: InlaySafety | null;
  /** true when inlay scale was capped to fit the RS budget */
  inlayClamped?: boolean;
  /** blocking problems with the current payload (already EC-aware) */
  validationErrors?: string[];
  /** applies safer picture settings when the decode test fails */
  onAutoFix?: () => void;
  /** shows Print Pro vector PDF export controls */
  proMode?: boolean;
  /** controlled substrate selection shared with Workbench */
  substrate?: SubstrateId;
  onSubstrateChange?: (next: SubstrateId) => void;
  /** shared live scan verification state lifted into Workbench */
  verification?: ScanVerification;
  /** when set, adapts PreviewPanel for Print Pro Batch CSV live sample proofing */
  batchContext?: BatchPreviewContext;
}) {
  const toast = useToast();
  const hasValidationErrors = Boolean(validationErrors && validationErrors.length > 0);
  const effectiveMatrix = hasValidationErrors ? null : matrix;
  const [localSubstrate, setLocalSubstrate] = useState<SubstrateId>("white");
  const substrate = externalSubstrate ?? localSubstrate;
  const setSubstrate = onSubstrateChange ?? setLocalSubstrate;
  const [sheet, setSheet] = useState(false);

  const localVerification = useScanVerification({
    payload,
    matrix: effectiveMatrix,
    style,
    logoGrid,
    logoN,
    substrate,
    inlaySafety,
    inlayClamped,
    enabled: !externalVerification,
  });
  const verification = externalVerification ?? localVerification;
  const { substrate: sub, checks, decode, passed, totalChecks, totalPassed, verified, subContrast } =
    verification;

  /* Keep the desktop preview card bounded within the visible viewport even at scrollY=0
     before sticky engages at top: 92px; on < lg breakpoints the lg:max-h utility is inactive. */
  const stickyRef = useRef<HTMLDivElement>(null);
  const [fitMaxHeight, setFitMaxHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = stickyRef.current;
    if (!el || typeof window === "undefined") return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const top = el.getBoundingClientRect().top;
        const remaining = Math.floor(window.innerHeight - Math.max(92, top) - 16);
        const next = top > 93 ? Math.max(420, remaining) : null;
        setFitMaxHeight((prev) => (prev === next ? prev : next));
      });
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [proMode]);

  /* print-shop loupe: magnify the squares under the cursor or via tap-to-zoom toggle */
  const [loupeOn, setLoupeOn] = useState(false);
  const [lens, setLens] = useState<LensState | null>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const magnifyBtnRef = useRef<HTMLButtonElement>(null);
  const hoverDismissedRef = useRef(false);
  const loupeHintId = useId();
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const lensRaf = useRef(0);
  const [finePointer, setFinePointer] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: fine)").matches,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia("(pointer: fine)");
    const onChange = (e: MediaQueryListEvent) => setFinePointer(e.matches);
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    if (typeof mql.addListener === "function") {
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    }
  }, []);
  useEffect(() => () => cancelAnimationFrame(lensRaf.current), []);

  const hasLens = lens !== null;
  useEffect(() => {
    if ((!loupeOn && !hasLens) || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      cancelAnimationFrame(lensRaf.current);
      setLens(null);
      if (loupeOn) {
        setLoupeOn(false);
        if (document.activeElement === scopeRef.current) {
          magnifyBtnRef.current?.focus();
        }
      } else {
        hoverDismissedRef.current = true;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loupeOn, hasLens]);

  useEffect(() => {
    if (!hasLens || typeof window === "undefined") return;
    let raf = 0;
    const syncFixedPosition = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = scopeRef.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sbRect = scrollBodyRef.current?.getBoundingClientRect();
        const clippedByScrollBody =
          Boolean(sbRect && sbRect.height > 0) &&
          (r.bottom <= sbRect!.top || r.top >= sbRect!.bottom);
        const outOfView =
          r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw || clippedByScrollBody;
        setLens((prev) => {
          if (!prev) return prev;
          const x = Math.max(0, Math.min(r.width, prev.x));
          const y = Math.max(0, Math.min(r.height, prev.y));
          const { fixedX, fixedY } = computeFixedLensPosition(
            r.left + x,
            r.top + y,
            prev.isTouch,
            vw,
            vh,
          );
          if (
            prev.x === x &&
            prev.y === y &&
            prev.w === r.width &&
            prev.fixedX === fixedX &&
            prev.fixedY === fixedY &&
            prev.outOfView === outOfView
          ) {
            return prev;
          }
          return { ...prev, x, y, w: r.width, fixedX, fixedY, outOfView };
        });
      });
    };
    window.addEventListener("scroll", syncFixedPosition, { capture: true, passive: true });
    window.addEventListener("resize", syncFixedPosition, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", syncFixedPosition, true);
      window.removeEventListener("resize", syncFixedPosition);
    };
  }, [hasLens]);

  const positionLens = (
    el: HTMLDivElement,
    clientX: number,
    clientY: number,
    pointerType: string,
  ) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    const y = Math.max(0, Math.min(r.height, clientY - r.top));
    const isTouch = pointerType === "touch";
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const { fixedX, fixedY } = computeFixedLensPosition(r.left + x, r.top + y, isTouch, vw, vh);
    cancelAnimationFrame(lensRaf.current);
    lensRaf.current = requestAnimationFrame(() =>
      setLens({ x, y, w: r.width, fixedX, fixedY, isTouch, outOfView: false }),
    );
  };
  const onScopeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn) return;
    positionLens(e.currentTarget, e.clientX, e.clientY, e.pointerType);
  };
  const onScopeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn) {
      if (hoverDismissedRef.current || !(finePointer && e.pointerType === "mouse")) return;
    }
    positionLens(e.currentTarget, e.clientX, e.clientY, e.pointerType);
  };
  const onScopeLeave = () => {
    hoverDismissedRef.current = false;
    if (loupeOn) return;
    cancelAnimationFrame(lensRaf.current);
    setLens(null);
  };
  const onScopeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!loupeOn || e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? LOUPE_KEY_STEP_FAST : LOUPE_KEY_STEP;
    let dx = 0;
    let dy = 0;
    let isHome = false;
    switch (e.key) {
      case "ArrowUp":
        dy = -step;
        break;
      case "ArrowDown":
        dy = step;
        break;
      case "ArrowLeft":
        dx = -step;
        break;
      case "ArrowRight":
        dx = step;
        break;
      case "Home":
        isHome = true;
        break;
      default:
        return;
    }
    e.preventDefault();
    cancelAnimationFrame(lensRaf.current);
    const r = e.currentTarget.getBoundingClientRect();
    const hasRect = r.width > 0 && r.height > 0;
    const w = hasRect ? r.width : 240;
    const h = hasRect ? r.height : w;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    setLens((prev) => {
      const baseX = prev ? prev.x : w / 2;
      const baseY = prev ? prev.y : h / 2;
      const x = isHome ? w / 2 : Math.max(0, Math.min(w, baseX + dx));
      const y = isHome ? h / 2 : Math.max(0, Math.min(h, baseY + dy));
      const { fixedX, fixedY } = computeFixedLensPosition(
        hasRect ? r.left + x : x,
        hasRect ? r.top + y : y,
        false,
        vw,
        vh,
      );
      return { x, y, w, fixedX, fixedY, isTouch: false, outOfView: false };
    });
  };
  const onToggleLoupe = () => {
    hoverDismissedRef.current = false;
    if (loupeOn) {
      cancelAnimationFrame(lensRaf.current);
      setLoupeOn(false);
      setLens(null);
      return;
    }
    setLoupeOn(true);
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const el = scopeRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      const hasRect = r.width > 0 && r.height > 0;
      const w = hasRect ? r.width : 240;
      const h = hasRect ? r.height : w;
      const x = w / 2;
      const y = h / 2;
      const { fixedX, fixedY } = computeFixedLensPosition(
        hasRect ? r.left + x : x,
        hasRect ? r.top + y : y,
        false,
        vw,
        vh,
      );
      setLens({ x, y, w, fixedX, fixedY, isTouch: false, outOfView: false });
    } else {
      const { fixedX, fixedY } = computeFixedLensPosition(120, 120, false, vw, vh);
      setLens({ x: 120, y: 120, w: 240, fixedX, fixedY, isTouch: false, outOfView: false });
    }
  };
  const showCheckerboard = style.transparentBg && substrate === "white";

  /* style state → renderer options (merged-logo grid included) */
  const renderOpts = (bg: string) => toRenderOptions(style, logoGrid, logoN, bg);

  /* spec floor: every EXPORT (PNG/SVG/PDF/print sheet) carries at least the
     4-module quiet zone from ISO 18004. The live preview shows exactly what
     was built; downloads never violate the spec. */
  const exportOpts = () => toExportRenderOptions(style, logoGrid, logoN);

  /* transparent-bg render so the code sits ON the substrate */
  const printedSVG = useMemo(
    () => (effectiveMatrix ? renderSVG(effectiveMatrix, renderOpts("transparent"), 640) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveMatrix, style, logoGrid, logoN],
  );

  // Sanitize SVG for defense-in-depth
  const printed = useMemo(() => sanitizeSvg(printedSVG), [printedSVG]);

  const safeExportPx = clampExportPx(style.exportPx);
  const safePdfWidthMm = clampPrintWidthMm(style.pdfWidthMm);

  const modulePx = effectiveMatrix ? safeExportPx / (effectiveMatrix.size + style.margin * 2) : 0;
  const printCm = ((safeExportPx / 300) * 2.54).toFixed(1);

  const doPng = async (): Promise<Blob | null> => {
    if (!effectiveMatrix) return null;
    const canvas = await renderCanvas(effectiveMatrix, exportOpts(), safeExportPx);
    return canvasToBlob(canvas);
  };

  const onDownloadPng = async () => {
    if (!effectiveMatrix) return;
    try {
      const blob = await doPng();
      if (!blob) return;
      downloadBlob(blob, `${filenameBase}.png`);
      toast("success", `PNG saved at ${safeExportPx} × ${safeExportPx}px`);
    } catch {
      toast("error", "PNG export failed — try again");
    }
  };

  const onDownloadSvg = () => {
    if (!effectiveMatrix) return;
    const blob = new Blob([renderSVG(effectiveMatrix, exportOpts(), safeExportPx)], {
      type: "image/svg+xml",
    });
    downloadBlob(blob, `${filenameBase}.svg`);
    toast("success", "SVG saved — compact vector paths, sharp at any size");
  };

  const onDownloadPdf = async () => {
    if (!effectiveMatrix) return;
    try {
      const pdfBytes = await renderPDFCompressed(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        cropMarks: style.pdfCropMarks,
      });
      downloadBlob(new Blob([pdfBytes], { type: "application/pdf" }), `${filenameBase}.pdf`);
      toast(
        "success",
        `Vector PDF saved at ${safePdfWidthMm} mm${style.pdfCropMarks ? " + crop marks" : ""}`,
      );
    } catch {
      toast("error", "PDF export failed — try again");
    }
  };

  const onDownloadEps = () => {
    if (!effectiveMatrix) return;
    try {
      const epsBytes = renderEPS(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        cropMarks: style.pdfCropMarks,
      });
      downloadBlob(new Blob([epsBytes], { type: "application/postscript" }), `${filenameBase}.eps`);
      toast(
        "success",
        `Vector EPS saved at ${safePdfWidthMm} mm${style.pdfCropMarks ? " + crop marks" : ""}`,
      );
    } catch {
      toast("error", "EPS export failed — try again");
    }
  };

  const onCopy = async () => {
    if (!effectiveMatrix) return;
    try {
      const blob = await doPng();
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast("success", "Image copied to clipboard");
    } catch {
      toast("error", "Clipboard blocked — use Download instead");
    }
  };

  const onCopySvg = async () => {
    if (!effectiveMatrix) return;
    try {
      const svg = renderSVG(effectiveMatrix, exportOpts(), safeExportPx);
      await navigator.clipboard.writeText(svg);
      toast("success", "SVG copied to clipboard");
    } catch {
      toast("error", "Clipboard blocked — use Save SVG instead");
    }
  };

  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const onShare = async () => {
    if (!effectiveMatrix) return;
    try {
      const blob = await doPng();
      if (!blob) return;
      const file = new File([blob], `${filenameBase}.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "My QR code" });
        toast("success", "Shared!");
      } else {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        toast("success", "Sharing isn't here — copied to clipboard instead");
      }
    } catch (err) {
      /* dismissals are quiet; real failures get a toast */
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast("error", "Sharing failed — use Download instead");
    }
  };

  return (
    <div
      ref={stickyRef}
      className="space-y-4 lg:sticky lg:top-[92px] lg:z-40"
      style={
        fitMaxHeight
          ? ({ "--preview-fit-h": `${fitMaxHeight}px` } as CSSProperties)
          : undefined
      }
    >
      <IndustrialCard
        id="preview"
        tabIndex={-1}
        aria-labelledby="preview-heading"
        className="flex flex-col scroll-mt-[76px] focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink lg:max-h-[min(calc(100dvh-108px),var(--preview-fit-h,calc(100dvh-108px)))] lg:scroll-mt-24"
        stripe={verified ? "var(--t-ok)" : "var(--t-accent)"}
      >
        {/* pinned header strip */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="pulse-dot h-2 w-2 rounded-full bg-ok" />
            <h2 id="preview-heading" className="font-display text-[15px] font-black tracking-tight text-ink">03 · Your QR code</h2>
          </div>
          {hasValidationErrors ? (
            <Tele tone="danger">fix errors to export</Tele>
          ) : effectiveMatrix && verified ? (
            <Tele tone="ok">✓ ready to scan</Tele>
          ) : effectiveMatrix && !verified ? (
            <Tele tone="warn">check the notes below</Tele>
          ) : null}
        </div>

        {/* batch sample-row switcher strip */}
        {batchContext && (
          <div
            data-testid="batch-row-switcher"
            className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface2/40 px-5 py-2"
          >
            {batchContext.hasRows ? (
              <>
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Previous sample row"
                    disabled={batchContext.totalRows <= 1}
                    onClick={() =>
                      batchContext.onSelectRow(
                        (batchContext.rowIndex - 1 + batchContext.totalRows) % batchContext.totalRows,
                      )
                    }
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 bg-surface text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={13} aria-hidden="true" />
                  </button>
                  <span
                    data-testid="batch-row-indicator"
                    className="min-w-0 truncate font-mono text-[11px] font-bold text-ink"
                    title={`Row ${batchContext.rowIndex + 1} of ${batchContext.totalRows} · ${batchContext.filename}`}
                  >
                    Row {batchContext.rowIndex + 1} of {batchContext.totalRows} · {batchContext.filename}
                  </span>
                  <button
                    type="button"
                    aria-label="Next sample row"
                    disabled={batchContext.totalRows <= 1}
                    onClick={() =>
                      batchContext.onSelectRow((batchContext.rowIndex + 1) % batchContext.totalRows)
                    }
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 bg-surface text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
                {batchContext.captionOverride && (
                  <span
                    data-testid="batch-row-caption"
                    className="max-w-[120px] shrink-0 truncate font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-muted"
                    title={batchContext.captionOverride}
                  >
                    {batchContext.captionOverride}
                  </span>
                )}
              </>
            ) : (
              <span
                data-testid="batch-row-indicator"
                className="truncate font-mono text-[10.5px] font-bold text-ink-muted"
              >
                Sample preview · Load or paste a CSV to preview rows
              </span>
            )}
          </div>
        )}

        {/* internally scrollable middle body */}
        <div
          ref={scrollBodyRef}
          data-testid="preview-scroll-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3"
        >
        {/* substrate selector */}
        <div className="px-5 pt-2.5">
          <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">
            <Layers size={12} /> See it on…
          </span>
          <div className="flex flex-wrap gap-1">
            {SUBSTRATES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={substrate === s.id}
                onClick={() => setSubstrate(s.id)}
                className={`flex min-h-[26px] items-center gap-1 rounded-full border-[1.5px] py-0.5 pl-1 pr-2 text-[10px] font-extrabold transition-[color,background-color,border-color,box-shadow] ${
                  substrate === s.id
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
          className={`scan-sweep relative mx-5 mt-2.5 flex flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-ink px-4 pb-3 pt-2 ${
            showCheckerboard ? "bg-checkerboard" : sub.cls
          }`}
        >
          <div className="relative z-2 mb-1.5 flex w-full items-center justify-between gap-2">
            <span className="-rotate-1 border border-ink/25 bg-surface/90 px-2 py-[3px] font-mono text-micro font-bold uppercase tracking-[0.16em] text-ink-dim">
              {showCheckerboard ? "transparent · paper" : `on ${sub.label.toLowerCase()} · ${sub.finish}`}
            </span>
            {effectiveMatrix && (
              <button
                ref={magnifyBtnRef}
                type="button"
                aria-pressed={loupeOn}
                aria-label="Magnify QR code"
                onClick={onToggleLoupe}
                className={`inline-flex min-h-[28px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] px-2.5 py-1 font-mono text-[10.5px] font-bold transition-colors ${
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
          {effectiveMatrix ? (
            <div className="relative w-full max-w-[196px]">
              <div
                ref={scopeRef}
                role="img"
                tabIndex={loupeOn ? 0 : undefined}
                aria-label={`Live QR code preview on ${sub.label.toLowerCase()} ${sub.finish} for ${payload.length > 80 ? `${payload.slice(0, 77)}…` : payload}`}
                aria-keyshortcuts={
                  loupeOn ? "ArrowUp ArrowDown ArrowLeft ArrowRight Home Escape" : undefined
                }
                aria-describedby={loupeOn ? loupeHintId : undefined}
                className={`qr-pop qr-live ${loupeOn ? "touch-none cursor-crosshair" : ""}`}
                dangerouslySetInnerHTML={{ __html: printed }}
                onPointerDown={onScopeDown}
                onPointerMove={onScopeMove}
                onPointerLeave={onScopeLeave}
                onKeyDown={onScopeKeyDown}
              />
              {lens &&
                !lens.outOfView &&
                typeof document !== "undefined" &&
                document.body &&
                createPortal(
                  <div
                    data-testid="qr-loupe-lens"
                    className={`pointer-events-none fixed left-0 top-0 z-60 h-[132px] w-[132px] overflow-hidden rounded-full border-[1.5px] border-ink shadow-brutal ${
                      showCheckerboard ? "bg-checkerboard" : ""
                    }`}
                    style={
                      showCheckerboard
                        ? { transform: `translate3d(${lens.fixedX}px, ${lens.fixedY}px, 0)` }
                        : {
                            transform: `translate3d(${lens.fixedX}px, ${lens.fixedY}px, 0)`,
                            background: sub.color,
                          }
                    }
                    aria-hidden
                  >
                    <div
                      className="qr-live absolute left-0 top-0"
                      style={{
                        width: lens.w * LOUPE_ZOOM,
                        maxWidth: "none",
                        transform: `translate3d(${LOUPE_RADIUS - lens.x * LOUPE_ZOOM}px, ${LOUPE_RADIUS - lens.y * LOUPE_ZOOM}px, 0)`,
                      }}
                      dangerouslySetInnerHTML={{ __html: printed }}
                    />
                    <span className="absolute left-1/2 top-1/2 h-[15px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                    <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[15px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                  </div>,
                  document.body,
                )}
              {loupeOn ? (
                <span
                  id={loupeHintId}
                  className="pointer-events-none absolute -bottom-1 right-0 z-2 rounded bg-surface/85 px-1.5 py-0.5 font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-dim"
                >
                  arrows, tap, or drag · Esc to close
                </span>
              ) : (
                finePointer &&
                !lens && (
                  <span className="pointer-events-none absolute -bottom-1 right-0 z-2 rounded bg-surface/85 px-1.5 py-0.5 font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-dim">
                    hover to magnify
                  </span>
                )
              )}
            </div>
          ) : (
            <div className="flex aspect-square w-full max-w-[220px] flex-col items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-dashed border-ink/30 bg-surface/70 px-6 text-center backdrop-blur-[1px]">
              <span className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-line bg-surface2/80 text-accent2">
                <ScanLine size={20} />
              </span>
              {hasValidationErrors ? (
                <div className="flex flex-col items-center gap-1.5" role="alert">
                  <p className="text-[13px] font-extrabold leading-snug text-ink">
                    {batchContext?.hasRows
                      ? `Fix row ${batchContext.rowIndex + 1} (${batchContext.filename}) to generate this code.`
                      : "Fix the highlighted fields above to generate your code."}
                  </p>
                  {validationErrors!.slice(0, 2).map((e) => (
                    <p key={e} className="text-[11.5px] font-bold text-danger">
                      {e}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="px-2 text-[13px] font-bold text-ink-dim">
                  {payload
                    ? "That's too much to fit! Shorten what you're sharing, or turn the Safety level down a little."
                    : "Fill in the form and your code appears here instantly."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* 2×2 spec grid */}
        {effectiveMatrix && (
          <div className="grid grid-cols-2 gap-2 px-5 pt-3">
            <SpecCell
              label="Size when saved"
              value={`${safeExportPx} px`}
              hint={`prints about ${printCm} cm wide`}
            />
            <SpecCell label="Each tiny square" value={`${modulePx.toFixed(1)} px`} hint="this small on a screen" />
            <SpecCell
              label="Stands out on"
              value={`${subContrast.toFixed(0)}:1`}
              tone={subContrast >= 4.5 ? "ok" : subContrast >= 3 ? "warn" : "danger"}
              hint={subContrast >= 4.5 ? `${sub.label.toLowerCase()} ✓` : `${sub.label.toLowerCase()} — a bit faint`}
            />
            <SpecCell
              label="Blank border"
              value={`${style.margin} squares`}
              tone={style.margin >= 4 ? "ok" : "danger"}
              hint={style.margin >= 4 ? "plenty of space ✓" : "needs at least 4"}
            />
          </div>
        )}

        {/* scan-safety report */}
        {effectiveMatrix && (
          <div
            aria-live="polite"
            className="mx-5 mt-3.5 overflow-hidden rounded-[12px] border-[1.5px] border-line"
          >
            <div className="flex items-center justify-between border-b-[1.5px] border-line bg-surface2/60 px-4 py-2">
              <span className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-ink-muted">
                <Gauge size={12} /> Scan checks
              </span>
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono text-[11.5px] font-bold ${
                    totalPassed === totalChecks
                      ? "text-ok"
                      : totalPassed >= totalChecks / 2
                        ? "text-warn"
                        : "text-danger"
                  }`}
                >
                  {totalPassed}/{totalChecks}
                </span>
                <span aria-hidden="true" className="flex items-center gap-1">
                  {decode && (
                    <span
                      className={`h-2 w-2 rounded-full ${
                        decode.status === "pass"
                          ? "bg-ok"
                          : decode.status === "testing"
                            ? "bg-warn"
                            : "bg-danger"
                      }`}
                    />
                  )}
                  {checks.map((c) => (
                    <span
                      key={c.label}
                      className={`h-2 w-2 rounded-full ${c.pass ? "bg-ok" : "bg-danger"}`}
                    />
                  ))}
                </span>
              </div>
            </div>
            {/* real decode test — always visible so users see live scanner proof immediately */}
            {decode && (
              <div className="flex items-center gap-3 border-b border-line-soft bg-surface2/40 px-4 py-2">
                {decode.status === "testing" ? (
                  <span className="pulse-dot h-2 w-2 shrink-0 rounded-full bg-warn" />
                ) : (
                  <PassFail pass={decode.status === "pass"}>
                    {decode.status === "pass" ? "pass" : decode.status === "error" ? "n/a" : "risk"}
                  </PassFail>
                )}
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12px] font-bold text-ink">
                    <ScanLine size={12} className="text-accent2" /> We scanned it for you
                  </p>
                  <p className="truncate text-[11px] font-medium text-ink-muted">
                    {decode.status === "testing"
                      ? "Scanning your code…"
                      : decode.status === "pass"
                        ? `It works! A phone camera can read it ✓${decode.ms ? ` (${decode.ms}ms)` : ""}`
                        : decode.status === "error"
                          ? "Couldn't run the scan test in this browser"
                          : "It won't scan — try more Fade, or make the picture smaller"}
                  </p>
                </div>
                {decode.status === "fail" && onAutoFix && (
                  <button
                    type="button"
                    onClick={onAutoFix}
                    className="ml-auto flex min-h-[28px] shrink-0 items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.04] active:scale-95"
                  >
                    <Sparkles size={11} /> Fix it for me
                  </button>
                )}
              </div>
            )}
            <details open={passed < checks.length || undefined} className="bg-surface">
              <summary className="cursor-pointer select-none px-4 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-ink-muted hover:text-ink">
                {passed === checks.length
                  ? `All ${checks.length} print checks passed — details`
                  : `${checks.length - passed} print ${checks.length - passed === 1 ? "check needs" : "checks need"} attention`}
              </summary>
              <ul className="divide-y divide-line-soft border-t border-line-soft bg-surface">
                {checks.map((c) => (
                  <li key={c.label} className="flex items-center gap-3 px-4 py-2">
                    <PassFail pass={c.pass}>{c.pass ? "pass" : "risk"}</PassFail>
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold text-ink">{c.label}</p>
                      <p className="truncate text-[11px] font-medium text-ink-muted">{c.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        )}
        {style.margin < 4 && (
          <p
            role="note"
            className="mx-5 mt-2.5 rounded-[10px] border border-warn/45 bg-warn/10 px-3 py-2 text-[11px] font-bold leading-snug text-warn"
          >
            Preview shows {style.margin} {style.margin === 1 ? "square" : "squares"} — saved files always keep at least a 4-square blank border for scan safety.
          </p>
        )}
        </div>

        {/* pinned export footer dock */}
        {batchContext ? (
          <div
            data-testid="preview-batch-footer"
            className="shrink-0 border-t-[1.5px] border-ink bg-surface px-4 py-2.5 sm:px-5 sm:py-3"
          >
            <div
              className={`flex items-center gap-2 rounded-[10px] border px-3 py-2 font-mono text-[11px] font-bold ${
                hasValidationErrors
                  ? "border-danger/40 bg-danger/10 text-danger"
                  : effectiveMatrix && verified
                    ? "border-ok/35 bg-ok/10 text-ok"
                    : "border-warn/40 bg-warn/10 text-warn"
              }`}
            >
              {effectiveMatrix && verified && !hasValidationErrors ? (
                <CircleCheck size={14} className="shrink-0" aria-hidden="true" />
              ) : (
                <TriangleAlert size={14} className="shrink-0" aria-hidden="true" />
              )}
              <span className="leading-snug">
                {hasValidationErrors
                  ? `Row ${batchContext.rowIndex + 1} has an error · Fix CSV or column mapping before building ZIP`
                  : effectiveMatrix && verified
                    ? `All ${totalChecks} scan checks passed · Previewing live batch style`
                    : `${totalPassed}/${totalChecks} scan checks passed · Review notes before building ZIP`}
              </span>
            </div>
          </div>
        ) : (
          <div
            data-testid="preview-export-dock"
            className="shrink-0 border-t-[1.5px] border-ink bg-surface px-4 py-2.5 sm:px-5 sm:py-3"
          >
          <div className="space-y-2">
            {/* Row 1: Primary downloads */}
            <div className="grid grid-cols-2 gap-2">
              <Pill onClick={onDownloadPng} disabled={!effectiveMatrix} className="w-full px-3! py-2! text-[12px]!">
                <Download size={14} aria-hidden="true" /> Save image
              </Pill>
              <Pill variant="dark" onClick={onDownloadSvg} disabled={!effectiveMatrix} className="w-full px-3! py-2! text-[12px]!">
                <ImageIcon size={14} aria-hidden="true" /> Save SVG
              </Pill>
            </div>
            {/* Row 2: Utility pills (Copy PNG, Copy SVG, Print it, optional Share) */}
            <div className={`grid gap-1.5 ${canShare ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
              <Pill
                variant="ghost"
                onClick={onCopy}
                disabled={!effectiveMatrix}
                title="Copy to clipboard"
                aria-label="Copy PNG to clipboard"
                className="w-full px-2! py-1.5! text-[10.5px]!"
              >
                <Copy size={12} aria-hidden="true" /> Copy PNG
              </Pill>
              <Pill
                variant="ghost"
                onClick={onCopySvg}
                disabled={!effectiveMatrix}
                title="Copy SVG markup to clipboard"
                aria-label="Copy SVG to clipboard"
                className="w-full px-2! py-1.5! text-[10.5px]!"
              >
                <Copy size={12} aria-hidden="true" /> Copy SVG
              </Pill>
              <RadixDialog.Root
                open={sheet && Boolean(effectiveMatrix)}
                onOpenChange={setSheet}
              >
                <RadixDialog.Trigger asChild>
                  <Pill
                    variant="ghost"
                    disabled={!effectiveMatrix}
                    title="Open a ready-to-print sheet"
                    aria-label="Print it (QR code)"
                    className="w-full px-2! py-1.5! text-[10.5px]!"
                  >
                    <Printer size={12} aria-hidden="true" /> Print it
                  </Pill>
                </RadixDialog.Trigger>
                {effectiveMatrix && (
                  <PrintSheet
                    onOpenChange={setSheet}
                    matrix={effectiveMatrix}
                    style={style}
                    payload={payload}
                    logoGrid={logoGrid}
                    logoN={logoN}
                  />
                )}
              </RadixDialog.Root>
              {canShare && (
                <Pill
                  variant="ghost"
                  onClick={onShare}
                  disabled={!effectiveMatrix}
                  title="Send to a friend"
                  aria-label="Share QR code"
                  className="w-full px-2! py-1.5! text-[10.5px]!"
                >
                  <Share2 size={12} aria-hidden="true" /> Share
                </Pill>
              )}
            </div>
          </div>
          {proMode && (
            <div className="mt-2 rounded-[10px] border-[1.5px] border-ink/25 bg-surface2/55 px-2.5 py-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] text-ink-dim">
                  Print Vector · exact mm
                </span>
                <div className="flex items-center gap-1.5">
                  <Pill
                    variant="dark"
                    onClick={onDownloadPdf}
                    disabled={!effectiveMatrix}
                    className="gap-1! px-2.5! py-1! text-[10px]! tracking-[0.05em]!"
                  >
                    <FileText size={12} aria-hidden="true" /> Save PDF
                  </Pill>
                  <Pill
                    variant="dark"
                    onClick={onDownloadEps}
                    disabled={!effectiveMatrix}
                    className="gap-1! px-2.5! py-1! text-[10px]! tracking-[0.05em]!"
                  >
                    <FileText size={12} aria-hidden="true" /> Save EPS
                  </Pill>
                </div>
              </div>
              {setStyle && (
                <>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {[25, 35, 50, 75, 100].map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setStyle((s) => ({ ...s, pdfWidthMm: mm }))}
                        aria-pressed={safePdfWidthMm === mm}
                        className={`min-h-[24px] rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                          safePdfWidthMm === mm
                            ? "border-ink bg-ink text-bg"
                            : "border-line bg-surface text-ink-muted hover:border-ink hover:text-ink"
                        }`}
                      >
                        {mm}mm
                      </button>
                    ))}
                    <ClampedNumberInput
                      value={safePdfWidthMm}
                      min={MIN_PRINT_WIDTH_MM}
                      max={MAX_PRINT_WIDTH_MM}
                      onCommit={(pdfWidthMm) => setStyle((s) => ({ ...s, pdfWidthMm }))}
                      unit="mm"
                      ariaLabel="Custom print width in millimeters"
                      size="sm"
                      className="ml-auto"
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-end">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] font-bold text-ink-dim">
                      <input
                        type="checkbox"
                        checked={style.pdfCropMarks}
                        onChange={(e) =>
                          setStyle((s) => ({ ...s, pdfCropMarks: e.target.checked }))
                        }
                        className="h-3.5 w-3.5 accent-accent"
                      />
                      Crop marks + 3mm bleed
                    </label>
                  </div>
                </>
              )}
            </div>
          )}
          {effectiveMatrix && (
            <p className="mt-2 flex items-center justify-between text-[10.5px] font-semibold text-ink-muted">
              <span>
                Prints about <span className="font-bold text-ink-dim">{printCm} cm</span> wide
              </span>
              <span className={Number(printCm) < 2 ? "font-bold text-danger" : "font-bold text-ok"}>
                {Number(printCm) < 2 ? "too small — make it bigger" : "big enough to scan ✓"}
              </span>
            </p>
          )}
          </div>
        )}
      </IndustrialCard>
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
  onOpenChange,
  matrix,
  style,
  payload,
  logoGrid,
  logoN,
}: {
  onOpenChange: (open: boolean) => void;
  matrix: QRMatrix;
  style: StyleState;
  payload: string;
  logoGrid: Uint8Array | null;
  logoN: number;
}) {
  const cm = ((clampExportPx(style.exportPx) / 300) * 2.54).toFixed(1);
  /* print exports always carry the 4-module quiet zone; sanitized like
     every other innerHTML sink (the esc() pass in the renderer is layer 1) */
  const svg = sanitizeSvg(
    renderSVG(matrix, toExportRenderOptions(style, logoGrid, logoN), 640),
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
    <div className="print-qr-frame relative min-w-0 max-w-full" key={key}>
      {TICKS.map((t) => (
        <span key={t} className={`pointer-events-none absolute h-3.5 w-3.5 border-neutral-400 ${t}`} />
      ))}
      <div className="print-qr qr-live max-w-full" style={{ width }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );

  /* Radix Dialog: real focus trap + focus restore + Escape handling */
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="print-backdrop fixed inset-0 z-100 bg-ink/70 backdrop-blur-[2px]" />
      <RadixDialog.Content
        onClick={(e) => {
          if (e.target === e.currentTarget) onOpenChange(false);
        }}
        className="print-overlay fixed inset-0 z-100 overflow-y-auto px-4 py-10 focus-visible:outline-hidden"
      >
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
                  <p className="mt-1.5 font-mono text-micro font-bold uppercase tracking-[0.28em] text-neutral-500">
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
                      {style.transparentBg ? " · transparent bg" : ""}
                    </span>
                  }
                />
                <Meta label="Safety" value={`Level ${style.ec}`} />
                <Meta label="Blank border" value={`${exportMargin(style.margin)} squares`} />
                <Meta label="Content" value={excerpt} />
              </div>

              <div className="mt-8 flex items-center justify-between gap-3 font-mono text-micro font-bold uppercase tracking-[0.14em] text-neutral-600">
                <span>Print at 100% scale — never “fit to page”</span>
                <span>generated locally · nothing sent</span>
              </div>
            </div>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
  );
}

function Meta({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="font-mono text-micro font-bold uppercase tracking-[0.18em] text-neutral-600">
        {label}
      </p>
      <p className="mt-0.5 truncate font-mono text-[11px] font-bold text-neutral-800">{value}</p>
    </div>
  );
}
