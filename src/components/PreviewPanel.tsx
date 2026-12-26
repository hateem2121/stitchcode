import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dialog as RadixDialog } from "radix-ui";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  FileText,
  Gauge,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  ScanLine,
  Search,
  Share2,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { QRMatrix } from "../lib/qr";
import {
  canvasToBlob,
  downloadBlob,
  layoutMetrics,
  renderCanvas,
  renderSVG,
} from "../lib/qr";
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
import { ClampedNumberInput, IndustrialCard, PassFail, Pill, Tele, useToast } from "./ui";

const LazyPrintVerifierModal = lazy(() =>
  import("./PrintVerifierModal").then((mod) => ({ default: mod.PrintVerifierModal })),
);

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
  canUndoAutoFix = false,
  onUndoAutoFix,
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
  /** applies safer picture/contrast/border settings when any check fails */
  onAutoFix?: () => void;
  canUndoAutoFix?: boolean;
  onUndoAutoFix?: () => void;
  /** shows Print Pro vector PDF/EPS/CMYK/N-Up export controls */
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
  const [verifierOpen, setVerifierOpen] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [busyExport, setBusyExport] = useState<null | "png" | "pdf" | "eps" | "nup">(null);

  const localVerification = useScanVerification({
    payload,
    matrix: effectiveMatrix,
    style,
    logoGrid,
    logoN,
    substrate,
    inlaySafety,
    inlayClamped,
    proMode,
    enabled: !externalVerification,
  });
  const verification = externalVerification ?? localVerification;
  const {
    substrate: sub,
    checks,
    decode,
    passed,
    totalChecks,
    totalPassed,
    verified,
    verifying,
    isoGrade,
  } = verification;

  const hasStaticFailure = effectiveMatrix !== null && passed < checks.length;
  const hasDecodeFailure = effectiveMatrix !== null && decode?.status === "fail";
  const anyFailure = hasStaticFailure || hasDecodeFailure;
  const showChecksExpanded = checksOpen || anyFailure;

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
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic test events may have no active pointer */
    }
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

  /* WYSIWYG preview: honor true style.bg whenever transparentBg is false!
     Previously forcing "transparent" made Swap Colours (white on dark) vanish
     and hid Honey/Ocean paper fills completely. */
  const previewBg = style.transparentBg ? "transparent" : style.bg;
  const printedSVG = useMemo(
    () =>
      effectiveMatrix
        ? renderSVG(effectiveMatrix, toRenderOptions(style, logoGrid, logoN, previewBg), 640)
        : "",
    [effectiveMatrix, style, logoGrid, logoN, previewBg],
  );
  const printed = useMemo(() => sanitizeSvg(printedSVG), [printedSVG]);

  const exportOpts = () => toExportRenderOptions(style, logoGrid, logoN);

  const safeExportPx = clampExportPx(style.exportPx);
  const safePdfWidthMm = clampPrintWidthMm(style.pdfWidthMm);
  const isCmyk = style.pdfColorSpace === "cmyk";

  const exportLayout = useMemo(
    () =>
      effectiveMatrix
        ? layoutMetrics(effectiveMatrix.size, exportMargin(style.margin), style.frameStyle)
        : null,
    [effectiveMatrix, style.margin, style.frameStyle],
  );
  const aspectRatio = exportLayout ? exportLayout.totalH / exportLayout.totalW : 1;
  const printCmW = (safeExportPx / 300) * 2.54;
  const printCmH = printCmW * aspectRatio;
  const pdfHeightMm = Math.round(safePdfWidthMm * aspectRatio);
  const activeDimLabel = proMode
    ? style.frameStyle !== "none"
      ? `${safePdfWidthMm} × ${pdfHeightMm} mm`
      : `${safePdfWidthMm} × ${safePdfWidthMm} mm`
    : style.frameStyle !== "none"
      ? `${safeExportPx} px · ${printCmW.toFixed(1)} × ${printCmH.toFixed(1)} cm`
      : `${safeExportPx} px · ${printCmW.toFixed(1)} cm`;
  const activeWidthCm = proMode ? safePdfWidthMm / 10 : printCmW;

  const doPng = async (): Promise<Blob | null> => {
    if (!effectiveMatrix) return null;
    const canvas = await renderCanvas(effectiveMatrix, exportOpts(), safeExportPx);
    const blob = await canvasToBlob(canvas);
    canvas.width = 0;
    canvas.height = 0;
    return blob;
  };

  const onDownloadPng = async () => {
    if (!effectiveMatrix || busyExport) return;
    setBusyExport("png");
    try {
      const blob = await doPng();
      if (!blob) return;
      downloadBlob(blob, `${filenameBase}.png`);
      toast("success", `PNG saved at ${safeExportPx} × ${Math.round(safeExportPx * aspectRatio)} px`);
    } catch {
      toast("error", "PNG export failed — try again");
    } finally {
      setBusyExport(null);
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
    if (!effectiveMatrix || busyExport) return;
    setBusyExport("pdf");
    try {
      const { renderPDFCompressed } = await import("../lib/pdf");
      const pdfBytes = await renderPDFCompressed(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        cropMarks: style.pdfCropMarks,
        colorSpace: style.pdfColorSpace ?? "rgb",
      });
      downloadBlob(new Blob([pdfBytes], { type: "application/pdf" }), `${filenameBase}.pdf`);
      toast(
        "success",
        `Vector PDF saved at ${safePdfWidthMm} mm${style.pdfCropMarks ? " + crop marks" : ""}${isCmyk ? " (CMYK K-only)" : ""}`,
      );
    } catch {
      toast("error", "PDF export failed — try again");
    } finally {
      setBusyExport(null);
    }
  };

  const onDownloadEps = async () => {
    if (!effectiveMatrix || busyExport) return;
    setBusyExport("eps");
    try {
      const { renderEPS } = await import("../lib/eps");
      const epsBytes = renderEPS(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        cropMarks: style.pdfCropMarks,
        colorSpace: style.pdfColorSpace ?? "rgb",
      });
      downloadBlob(new Blob([epsBytes], { type: "application/postscript" }), `${filenameBase}.eps`);
      toast(
        "success",
        `Vector EPS saved at ${safePdfWidthMm} mm${style.pdfCropMarks ? " + crop marks" : ""}${isCmyk ? " (CMYK)" : ""}`,
      );
    } catch {
      toast("error", "EPS export failed — try again");
    } finally {
      setBusyExport(null);
    }
  };

  const onDownloadNUp = async () => {
    if (!effectiveMatrix || busyExport) return;
    setBusyExport("nup");
    try {
      const { renderNUpPDF } = await import("../lib/pdf");
      const { bytes, count, cols, rows } = await renderNUpPDF(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        paper: "a4",
        gapMm: 6,
        colorSpace: style.pdfColorSpace ?? "cmyk",
      });
      downloadBlob(new Blob([bytes], { type: "application/pdf" }), `${filenameBase}-${count}up-a4.pdf`);
      toast("success", `A4 ${count}-up gang sheet (${cols}×${rows} at ${safePdfWidthMm} mm) saved`);
    } catch {
      toast("error", "N-up PDF export failed — try again");
    } finally {
      setBusyExport(null);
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
      toast("error", "Clipboard blocked — use Save image instead");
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
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast("error", "Sharing failed — use Save image instead");
    }
  };

  const headerDotClass = hasValidationErrors || hasDecodeFailure
    ? "bg-danger"
    : anyFailure || verifying
      ? "bg-warn"
      : "bg-ok";

  const cardStripe = hasValidationErrors || hasDecodeFailure
    ? "var(--t-danger)"
    : anyFailure
      ? "var(--t-warn)"
      : "var(--t-ok)";

  const srVerdictText = hasValidationErrors
    ? "Fix form errors to export your QR code."
    : !effectiveMatrix
      ? "Fill in the form to generate your QR code."
      : verified
        ? `Ready to scan: ${totalPassed} of ${totalChecks} checks passed, ISO grade ${isoGrade?.letter ?? "A"}.`
        : verifying
          ? "Verifying QR code scan reliability."
          : `${totalPassed} of ${totalChecks} scan checks passed. Open scan checks for details.`;

  return (
    <div className="space-y-4 lg:sticky lg:top-[76px] lg:z-40">
      <IndustrialCard
        id="preview"
        tabIndex={-1}
        aria-labelledby="preview-heading"
        className="flex flex-col scroll-mt-[76px] focus:outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent2 lg:max-h-[calc(100dvh-92px)] lg:scroll-mt-24"
        stripe={cardStripe}
      >
        {/* Scoped concise screen-reader live region (replaces chatty full-list aria-live) */}
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {srVerdictText}
        </span>

        {/* Pinned honest status header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-2">
            <span className={`pulse-dot h-2.5 w-2.5 rounded-full ${headerDotClass}`} aria-hidden="true" />
            <h2 id="preview-heading" className="font-display text-[15px] font-black tracking-tight text-ink">
              03 · Your QR code
            </h2>
          </div>
          {hasValidationErrors ? (
            <Tele tone="danger">fix errors to export</Tele>
          ) : effectiveMatrix && verified ? (
            <button
              type="button"
              onClick={() => setChecksOpen((o) => !o)}
              aria-expanded={showChecksExpanded}
              className="cursor-pointer rounded-[6px] transition-opacity hover:opacity-85"
            >
              <Tele tone="ok">✓ ready to scan</Tele>
            </button>
          ) : effectiveMatrix && verifying ? (
            <Tele tone="warn">verifying…</Tele>
          ) : effectiveMatrix ? (
            <button
              type="button"
              onClick={() => setChecksOpen((o) => !o)}
              aria-expanded={showChecksExpanded}
              className="cursor-pointer rounded-[6px] transition-opacity hover:opacity-85"
            >
              <Tele tone={hasDecodeFailure ? "danger" : "warn"}>check the notes below</Tele>
            </button>
          ) : null}
        </div>

        {/* Batch sample-row switcher strip with direct row jump + test-export */}
        {batchContext && (
          <div
            data-testid="batch-row-switcher"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-surface2/40 px-4 py-2 sm:px-5"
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
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 bg-surface text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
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
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink/40 bg-surface text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {batchContext.totalRows > 1 && (
                    <select
                      aria-label="Jump to batch row"
                      value={batchContext.rowIndex}
                      onChange={(e) => batchContext.onSelectRow(Number(e.target.value))}
                      className="h-7 cursor-pointer rounded-full border border-line bg-surface px-2 font-mono text-[10px] font-bold text-ink"
                    >
                      {Array.from({ length: Math.min(batchContext.totalRows, 100) }, (_, i) => (
                        <option key={i} value={i}>
                          Row {i + 1}
                        </option>
                      ))}
                    </select>
                  )}
                  {batchContext.captionOverride && (
                    <span
                      data-testid="batch-row-caption"
                      className="max-w-[110px] shrink-0 truncate font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-muted"
                      title={batchContext.captionOverride}
                    >
                      {batchContext.captionOverride}
                    </span>
                  )}
                  {effectiveMatrix && (
                    <button
                      type="button"
                      onClick={onDownloadSvg}
                      title="Test-export this sample row as SVG"
                      className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-ink/40 bg-surface px-2 font-mono text-[10px] font-bold text-ink hover:border-ink"
                    >
                      <Download size={11} aria-hidden="true" /> Test
                    </button>
                  )}
                </div>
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

        {/* Generous middle body — fits without scrolling on standard laptops, falls back cleanly on short screens */}
        <div
          ref={scrollBodyRef}
          data-testid="preview-scroll-body"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2.5"
        >
          {/* Single-row Material / Substrate Selector */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 px-4 pt-2 sm:flex-nowrap sm:px-5">
            <span className="flex shrink-0 items-center gap-1 text-[10px] font-bold uppercase tracking-[0.08em] text-ink-muted">
              <Layers size={11} aria-hidden="true" /> Surface
            </span>
            <div className="flex flex-wrap items-center gap-1 sm:flex-nowrap">
              {SUBSTRATES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={substrate === s.id}
                  onClick={() => setSubstrate(s.id)}
                  className={`flex min-h-[26px] cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] py-0.5 pl-1 pr-1.5 text-[9.5px] font-extrabold transition-[color,background-color,border-color,box-shadow] ${
                    substrate === s.id
                      ? "border-ink bg-active-bg text-active-ink shadow-brutal-accent"
                      : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                  }`}
                >
                  <span className={`h-3 w-3 shrink-0 rounded-full border border-ink/40 ${s.cls}`} />
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Generous WYSIWYG QR Stage on real substrate */}
          <div
            className={`scan-sweep relative mx-4 mt-2 flex flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-ink px-3.5 pb-2.5 pt-2 sm:mx-5 ${
              showCheckerboard ? "bg-checkerboard" : sub.cls
            }`}
          >
            <div className="relative z-2 mb-1.5 flex w-full items-center justify-between gap-1.5">
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] border border-ink/25 bg-surface/92 px-1.5 py-[2px] font-mono text-[9.5px] font-bold uppercase tracking-[0.08em] text-ink-dim">
                {showCheckerboard
                  ? "transparent · paper"
                  : style.transparentBg
                    ? `direct · ${sub.label.toLowerCase()}`
                    : `on ${sub.label.toLowerCase()} · ${sub.finish}`}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {effectiveMatrix && !loupeOn && finePointer && !lens && (
                  <span className="hidden whitespace-nowrap rounded bg-surface/88 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.06em] text-ink-dim sm:inline">
                    hover to magnify
                  </span>
                )}
                {effectiveMatrix && (
                  <button
                    ref={magnifyBtnRef}
                    type="button"
                    aria-pressed={loupeOn}
                    aria-label="Magnify QR code"
                    onClick={onToggleLoupe}
                    className={`inline-flex min-h-[26px] shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                      loupeOn
                        ? "border-ink bg-active-bg text-active-ink shadow-brutal-accent"
                        : "border-ink bg-surface/95 text-ink hover:bg-active-bg hover:text-active-ink"
                    }`}
                  >
                    <Search size={11} aria-hidden="true" />
                    Magnify
                  </button>
                )}
              </div>
            </div>

            {effectiveMatrix ? (
              <div className="relative w-full max-w-[204px]">
                <div
                  ref={scopeRef}
                  role="img"
                  tabIndex={loupeOn ? 0 : undefined}
                  aria-label={`Live QR code preview on ${sub.label.toLowerCase()} ${sub.finish} for ${payload.length > 80 ? `${payload.slice(0, 77)}…` : payload}`}
                  aria-keyshortcuts={
                    loupeOn ? "ArrowUp ArrowDown ArrowLeft ArrowRight Home Escape" : undefined
                  }
                  aria-describedby={loupeOn ? loupeHintId : undefined}
                  className={`qr-pop qr-live overflow-hidden rounded-[6px] ${
                    !style.transparentBg ? "shadow-[0_2px_10px_rgba(0,0,0,0.18)] ring-1 ring-black/10" : ""
                  } ${loupeOn ? "touch-none cursor-crosshair" : ""}`}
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
                      className={`pointer-events-none fixed left-0 top-0 z-60 h-[132px] w-[132px] overflow-hidden rounded-full border-[2px] border-ink shadow-brutal ${
                        showCheckerboard ? "bg-checkerboard" : ""
                      }`}
                      style={
                        showCheckerboard
                          ? { transform: `translate3d(${lens.fixedX}px, ${lens.fixedY}px, 0)` }
                          : {
                              transform: `translate3d(${lens.fixedX}px, ${lens.fixedY}px, 0)`,
                              background: style.transparentBg ? sub.color : style.bg,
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
                      {/* Dual-contrast crosshair visible on BOTH dark and light modules */}
                      <span className="absolute left-1/2 top-1/2 h-[18px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90" />
                      <span className="absolute left-1/2 top-1/2 h-[3px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/90" />
                      <span className="absolute left-1/2 top-1/2 h-[14px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent" />
                      <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[14px] -translate-x-1/2 -translate-y-1/2 bg-accent" />
                    </div>,
                    document.body,
                  )}
              </div>
            ) : (
              <div className="flex aspect-square w-full max-w-[220px] flex-col items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-dashed border-ink/30 bg-surface/80 px-5 text-center backdrop-blur-[1px]">
                <span className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-line bg-surface2/80 text-accent2">
                  <ScanLine size={20} aria-hidden="true" />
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

            {effectiveMatrix && loupeOn && (
              <span
                id={loupeHintId}
                className="mt-1.5 rounded bg-surface/90 px-2 py-0.5 font-mono text-micro font-bold uppercase tracking-[0.12em] text-ink-dim"
              >
                arrows, tap, or drag · Esc to close
              </span>
            )}
          </div>

          {/* Compact Live Verdict + ISO 15415 Grade + Collapsible Scan Checks (replaces bloated 2x2 grid) */}
          {effectiveMatrix && (
            <div className="mx-4 mt-2.5 overflow-hidden rounded-[12px] border-[1.5px] border-line sm:mx-5">
              {/* Compact telemetry + live decode row */}
              <div className="flex items-center justify-between gap-2 border-b border-line bg-surface2/55 px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {decode?.status === "testing" ? (
                    <span className="pulse-dot h-2 w-2 shrink-0 rounded-full bg-warn" aria-hidden="true" />
                  ) : (
                    <PassFail pass={decode?.status === "pass"}>
                      {decode?.status === "pass" ? "pass" : decode?.status === "error" ? "n/a" : "risk"}
                    </PassFail>
                  )}
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-bold leading-snug text-ink">
                      {decode?.status === "testing"
                        ? "Scanning your code…"
                        : decode?.status === "pass"
                          ? `It works! Verified${decode.ms ? ` (${decode.ms}ms)` : ""}`
                          : decode?.status === "error"
                            ? "Scan test unavailable in this browser"
                            : "It won't scan — try Fix it for me below"}
                    </p>
                    <p className="font-mono text-[10px] font-semibold text-ink-muted">
                      {activeDimLabel}
                      {isoGrade ? ` · ${isoGrade.xDimMm.toFixed(2)} mm/dot` : ""}
                    </p>
                  </div>
                </div>
                {isoGrade && (
                  <span
                    title={`ISO/IEC 15415:2024 print grade ${isoGrade.letter} (${isoGrade.score.toFixed(1)}/4.0)`}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-[6px] border px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-[0.06em] ${
                      isoGrade.letter === "A" || isoGrade.letter === "B"
                        ? "border-ok/50 bg-ok/10 text-ok"
                        : isoGrade.letter === "C"
                          ? "border-warn/50 bg-warn/10 text-warn"
                          : "border-danger/50 bg-danger/10 text-danger"
                    }`}
                  >
                    ISO {isoGrade.letter}
                  </span>
                )}
              </div>

              {/* Actionable Fix + Undo bar whenever ANY static or decode check fails */}
              {(anyFailure || canUndoAutoFix) && (onAutoFix || onUndoAutoFix) && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-warn/10 px-3.5 py-2">
                  <span className="text-[11px] font-bold leading-snug text-ink">
                    {anyFailure
                      ? "Scan risk detected — auto-tune contrast, border & logo?"
                      : "Auto-fix applied — you can undo if needed."}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canUndoAutoFix && onUndoAutoFix && (
                      <button
                        type="button"
                        onClick={onUndoAutoFix}
                        className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-full border border-ink bg-surface px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-ink hover:bg-surface2"
                      >
                        <RotateCcw size={11} aria-hidden="true" /> Undo
                      </button>
                    )}
                    {anyFailure && onAutoFix && (
                      <button
                        type="button"
                        onClick={onAutoFix}
                        className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-full border-[1.5px] border-ink bg-accent px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-accent-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
                      >
                        <Sparkles size={11} aria-hidden="true" /> Fix it for me
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Expandable Scan checks & ISO 15415 drawer (untruncated messages!) */}
              <button
                type="button"
                aria-expanded={showChecksExpanded}
                onClick={() => setChecksOpen((o) => !o)}
                className="flex min-h-[34px] w-full cursor-pointer items-center justify-between gap-2 bg-surface px-3.5 py-1.5 text-left transition-colors hover:bg-surface2/50"
              >
                <span className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-[0.1em] text-ink-muted">
                  <Gauge size={12} aria-hidden="true" /> Scan checks
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={`font-mono text-[11px] font-bold ${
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
                  <ChevronDown
                    size={13}
                    aria-hidden="true"
                    className={`text-ink-muted transition-transform ${showChecksExpanded ? "rotate-180" : ""}`}
                  />
                </span>
              </button>

              {showChecksExpanded && (
                <div className="border-t border-line-soft bg-surface">
                  <ul className="divide-y divide-line-soft">
                    {checks.map((c) => (
                      <li key={c.label} className="flex items-start gap-2.5 px-3.5 py-2">
                        <span className="mt-0.5">
                          <PassFail pass={c.pass}>{c.pass ? "pass" : "risk"}</PassFail>
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] font-bold text-ink">{c.label}</p>
                          <p className="break-words text-[11px] font-medium leading-snug text-ink-muted">
                            {c.detail}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {isoGrade && (
                    <div className="border-t border-line-soft bg-surface2/40 px-3.5 py-2">
                      <p className="mb-1.5 font-mono text-[9.5px] font-extrabold uppercase tracking-[0.12em] text-ink-muted">
                        ISO/IEC 15415:2024 Breakdown · Score {isoGrade.score.toFixed(1)}/4.0
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {isoGrade.metrics.map((m) => (
                          <div
                            key={m.code}
                            title={`${m.label}: ${m.note}`}
                            className="rounded-[7px] border border-line-soft bg-surface px-2 py-1"
                          >
                            <div className="flex items-center justify-between font-mono text-[9.5px] font-bold">
                              <span className="text-ink-muted">{m.code}</span>
                              <span className={m.grade >= 3 ? "text-ok" : m.grade >= 2 ? "text-warn" : "text-danger"}>
                                {m.letter}
                              </span>
                            </div>
                            <p className="truncate font-mono text-[9.5px] font-semibold text-ink">
                              {m.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {style.margin < 4 && (
            <p
              role="note"
              className="mx-4 mt-2 rounded-[10px] border border-warn/45 bg-warn/10 px-3 py-1.5 text-[11px] font-bold leading-snug text-warn sm:mx-5"
            >
              Preview shows {style.margin} {style.margin === 1 ? "square" : "squares"} — saved files always keep at least a 4-square blank border for scan safety.
            </p>
          )}
        </div>

        {/* Pinned streamlined export dock */}
        {batchContext ? (
          <div
            data-testid="preview-batch-footer"
            className="shrink-0 border-t-[1.5px] border-ink bg-surface px-4 py-2.5 sm:px-5"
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
            className="shrink-0 border-t-[1.5px] border-ink bg-surface px-4 py-2.5 sm:px-5"
          >
            {proMode ? (
              <div className="space-y-2">
                {/* Press-ready Primary Row: Save PDF + Save EPS + N-Up Gang Sheet */}
                <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                  <Pill
                    onClick={onDownloadPdf}
                    disabled={!effectiveMatrix || busyExport !== null}
                    className="w-full whitespace-nowrap px-3! py-2! text-[11.5px]!"
                  >
                    {busyExport === "pdf" ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <FileText size={13} aria-hidden="true" />
                    )}{" "}
                    Save PDF
                  </Pill>
                  <Pill
                    variant="dark"
                    onClick={onDownloadEps}
                    disabled={!effectiveMatrix || busyExport !== null}
                    className="w-full whitespace-nowrap px-3! py-2! text-[11.5px]!"
                  >
                    <FileText size={13} aria-hidden="true" /> Save EPS
                  </Pill>
                  <Pill
                    variant="ghost"
                    onClick={onDownloadNUp}
                    disabled={!effectiveMatrix || busyExport !== null}
                    title="Export A4 N-up gang-sheet PDF imposition"
                    aria-label="Export A4 N-up gang sheet PDF"
                    className="whitespace-nowrap px-2.5! py-2! text-[10.5px]!"
                  >
                    {busyExport === "nup" ? (
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Grid2x2 size={13} aria-hidden="true" />
                    )}{" "}
                    N-Up
                  </Pill>
                </div>

                {/* Compact Prepress Controls Strip: mm presets + custom mm + Crop + CMYK K-only */}
                {setStyle && (
                  <div className="rounded-[10px] border border-line bg-surface2/55 px-2.5 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {[25, 35, 50, 75, 100].map((mm) => (
                        <button
                          key={mm}
                          type="button"
                          onClick={() => setStyle((s) => ({ ...s, pdfWidthMm: mm }))}
                          aria-pressed={safePdfWidthMm === mm}
                          className={`min-h-[26px] cursor-pointer rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                            safePdfWidthMm === mm
                              ? "border-ink bg-active-bg text-active-ink"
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
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="flex min-h-[26px] cursor-pointer items-center gap-1.5 text-[10.5px] font-bold text-ink-dim">
                        <input
                          type="checkbox"
                          checked={style.pdfCropMarks}
                          onChange={(e) =>
                            setStyle((s) => ({ ...s, pdfCropMarks: e.target.checked }))
                          }
                          className="h-4 w-4 accent-accent"
                        />
                        Crop marks + 3mm bleed
                      </label>
                      <label className="flex min-h-[26px] cursor-pointer items-center gap-1.5 text-[10.5px] font-bold text-ink-dim">
                        <input
                          type="checkbox"
                          checked={isCmyk}
                          onChange={(e) =>
                            setStyle((s) => ({
                              ...s,
                              pdfColorSpace: e.target.checked ? "cmyk" : "rgb",
                            }))
                          }
                          className="h-4 w-4 accent-accent"
                        />
                        K-Only CMYK
                      </label>
                    </div>
                  </div>
                )}

                {/* Secondary Web & Proof Strip (single-line, zero 2-line wrapping) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onDownloadPng}
                    disabled={!effectiveMatrix || busyExport !== null}
                    className="inline-flex min-h-[30px] flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-ink/40 bg-surface px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.04em] text-ink transition-colors hover:border-ink hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Download size={12} aria-hidden="true" /> Save image
                  </button>
                  <button
                    type="button"
                    onClick={onDownloadSvg}
                    disabled={!effectiveMatrix}
                    className="inline-flex min-h-[30px] flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border-[1.5px] border-ink/40 bg-surface px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-[0.04em] text-ink transition-colors hover:border-ink hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ImageIcon size={12} aria-hidden="true" /> Save SVG
                  </button>
                  <button
                    type="button"
                    onClick={onCopy}
                    disabled={!effectiveMatrix}
                    title="Copy to clipboard"
                    aria-label="Copy PNG to clipboard"
                    className="inline-flex min-h-[30px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface px-2 py-1 text-[10px] font-bold text-ink-dim transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Copy size={11} aria-hidden="true" /> PNG
                  </button>
                  <button
                    type="button"
                    onClick={onCopySvg}
                    disabled={!effectiveMatrix}
                    title="Copy SVG markup to clipboard"
                    aria-label="Copy SVG to clipboard"
                    className="inline-flex min-h-[30px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface px-2 py-1 text-[10px] font-bold text-ink-dim transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Copy size={11} aria-hidden="true" /> SVG
                  </button>
                  <RadixDialog.Root open={sheet && Boolean(effectiveMatrix)} onOpenChange={setSheet}>
                    <RadixDialog.Trigger asChild>
                      <button
                        type="button"
                        disabled={!effectiveMatrix}
                        title="Open a ready-to-print sheet"
                        aria-label="Print it (QR code)"
                        className="inline-flex min-h-[30px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface px-2 py-1 text-[10px] font-bold text-ink-dim transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Printer size={11} aria-hidden="true" /> Proof
                      </button>
                    </RadixDialog.Trigger>
                    {effectiveMatrix && (
                      <PrintSheet
                        onOpenChange={setSheet}
                        matrix={effectiveMatrix}
                        style={style}
                        payload={payload}
                        logoGrid={logoGrid}
                        logoN={logoN}
                        proMode={proMode}
                        onDownloadNUp={onDownloadNUp}
                      />
                    )}
                  </RadixDialog.Root>
                  <button
                    type="button"
                    onClick={() => setVerifierOpen(true)}
                    disabled={!effectiveMatrix}
                    title="Verify a printed photo locally"
                    aria-label="Verify printed QR photo"
                    className="inline-flex min-h-[30px] cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface px-2 py-1 text-[10px] font-bold text-ink-dim transition-colors hover:border-ink hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Camera size={11} aria-hidden="true" /> Verify
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {/* Studio Primary Row */}
                <div className="grid grid-cols-2 gap-2">
                  <Pill
                    onClick={onDownloadPng}
                    disabled={!effectiveMatrix || busyExport !== null}
                    className="w-full whitespace-nowrap px-3! py-2! text-[12px]!"
                  >
                    {busyExport === "png" ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Download size={14} aria-hidden="true" />
                    )}{" "}
                    Save image
                  </Pill>
                  <Pill
                    variant="dark"
                    onClick={onDownloadSvg}
                    disabled={!effectiveMatrix}
                    className="w-full whitespace-nowrap px-3! py-2! text-[12px]!"
                  >
                    <ImageIcon size={14} aria-hidden="true" /> Save SVG
                  </Pill>
                </div>

                {/* Studio Utility Row: crisp single-line pills (zero 2-line wrapping) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Pill
                    variant="ghost"
                    onClick={onCopy}
                    disabled={!effectiveMatrix}
                    title="Copy to clipboard"
                    aria-label="Copy PNG to clipboard"
                    className="min-h-[32px] flex-1 whitespace-nowrap px-2! py-1! text-[10.5px]!"
                  >
                    <Copy size={12} aria-hidden="true" /> Copy PNG
                  </Pill>
                  <Pill
                    variant="ghost"
                    onClick={onCopySvg}
                    disabled={!effectiveMatrix}
                    title="Copy SVG markup to clipboard"
                    aria-label="Copy SVG to clipboard"
                    className="min-h-[32px] flex-1 whitespace-nowrap px-2! py-1! text-[10.5px]!"
                  >
                    <Copy size={12} aria-hidden="true" /> Copy SVG
                  </Pill>
                  <RadixDialog.Root open={sheet && Boolean(effectiveMatrix)} onOpenChange={setSheet}>
                    <RadixDialog.Trigger asChild>
                      <Pill
                        variant="ghost"
                        disabled={!effectiveMatrix}
                        title="Open a ready-to-print sheet"
                        aria-label="Print it (QR code)"
                        className="min-h-[32px] flex-1 whitespace-nowrap px-2! py-1! text-[10.5px]!"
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
                        proMode={proMode}
                      />
                    )}
                  </RadixDialog.Root>
                  <button
                    type="button"
                    onClick={() => setVerifierOpen(true)}
                    disabled={!effectiveMatrix}
                    title="Verify a printed QR photo locally"
                    aria-label="Verify printed QR photo"
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-ink bg-surface text-ink shadow-brutal-sm transition-colors hover:bg-surface2 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Camera size={13} aria-hidden="true" />
                  </button>
                  {canShare && (
                    <Pill
                      variant="ghost"
                      onClick={onShare}
                      disabled={!effectiveMatrix}
                      title="Send to a friend"
                      aria-label="Share QR code"
                      className="min-h-[32px] shrink-0 whitespace-nowrap px-2.5! py-1! text-[10.5px]!"
                    >
                      <Share2 size={12} aria-hidden="true" /> Share
                    </Pill>
                  )}
                </div>
              </div>
            )}

            {/* Honest synced physical size footer */}
            {effectiveMatrix && (
              <p className="mt-2 flex items-center justify-between text-[10.5px] font-semibold text-ink-muted">
                <span>
                  {proMode ? "Press trim: " : "Prints about "}
                  <span className="font-bold text-ink-dim">
                    {proMode
                      ? `${safePdfWidthMm} × ${pdfHeightMm} mm`
                      : `${printCmW.toFixed(1)} cm`}
                  </span>
                </span>
                <span className={activeWidthCm < 2 ? "font-bold text-danger" : "font-bold text-ok"}>
                  {activeWidthCm < 2 ? "too small — make it bigger" : "big enough to scan ✓"}
                </span>
              </p>
            )}
          </div>
        )}
      </IndustrialCard>

      {verifierOpen && effectiveMatrix && (
        <Suspense fallback={null}>
          <LazyPrintVerifierModal
            open={verifierOpen}
            onOpenChange={setVerifierOpen}
            expectedPayload={payload}
          />
        </Suspense>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Print proof sheet — dark backdrop, true framed WxH, offset ticks    */
/* ------------------------------------------------------------------ */
const TICKS = [
  "-top-3.5 -left-3.5 border-t border-l",
  "-top-3.5 -right-3.5 border-t border-r",
  "-bottom-3.5 -left-3.5 border-b border-l",
  "-bottom-3.5 -right-3.5 border-b border-r",
];

function PrintSheet({
  onOpenChange,
  matrix,
  style,
  payload,
  logoGrid,
  logoN,
  proMode = false,
  onDownloadNUp,
}: {
  onOpenChange: (open: boolean) => void;
  matrix: QRMatrix;
  style: StyleState;
  payload: string;
  logoGrid: Uint8Array | null;
  logoN: number;
  proMode?: boolean;
  onDownloadNUp?: () => void;
}) {
  const layout = layoutMetrics(matrix.size, exportMargin(style.margin), style.frameStyle);
  const aspect = layout.totalH / layout.totalW;
  const widthCmNum = proMode
    ? clampPrintWidthMm(style.pdfWidthMm) / 10
    : (clampExportPx(style.exportPx) / 300) * 2.54;
  const heightCmNum = widthCmNum * aspect;
  const cmW = widthCmNum.toFixed(1);
  const cmH = heightCmNum.toFixed(1);
  const exceedsA4Width = widthCmNum > 17.5;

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
    <div className="print-qr-frame relative min-w-0 max-w-full p-1" key={key}>
      {TICKS.map((t) => (
        <span key={t} className={`pointer-events-none absolute h-3.5 w-3.5 border-neutral-400 ${t}`} />
      ))}
      <div className="print-qr qr-live max-w-full" style={{ width }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );

  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay
        className="print-backdrop fixed inset-0 z-100 backdrop-blur-[2px]"
        style={{ background: "var(--t-backdrop)" }}
      />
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
        <div className="print-toolbar sticky top-4 z-10 mx-auto mb-6 flex w-fit flex-wrap items-center gap-2 rounded-full border-[1.5px] border-chrome-border bg-chrome px-2 py-2 shadow-brutal-accent">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-accent px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-accent-ink transition-transform hover:scale-[1.03] active:scale-95"
          >
            <Printer size={14} aria-hidden="true" /> Print this sheet
          </button>
          {onDownloadNUp && (
            <button
              type="button"
              onClick={onDownloadNUp}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-chrome-border px-3.5 py-2 text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-chrome-ink transition-colors hover:bg-white/10"
            >
              <Grid2x2 size={13} aria-hidden="true" /> A4 N-Up PDF
            </button>
          )}
          <RadixDialog.Close
            type="button"
            className="cursor-pointer rounded-full px-4 py-2 text-[12px] font-extrabold uppercase tracking-[0.08em] text-chrome-muted transition-colors hover:text-chrome-ink"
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
                  Print proof {proMode ? "· Print Pro" : ""}
                </p>
              </div>
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-neutral-500">
                {date}
              </p>
            </div>
            <div className="mt-4 border-t-2 border-neutral-900" />

            {exceedsA4Width && (
              <p className="mt-4 rounded border border-amber-400 bg-amber-50 px-3 py-2 font-mono text-[11px] font-bold text-amber-900">
                Warning: {cmW} cm exceeds standard A4/Letter printable width (~17.5 cm) and will scale down on desktop printers. Use Vector PDF/EPS for large-format output.
              </p>
            )}

            <div className="flex justify-center py-10">{framed(`${cmW}cm`, "main")}</div>
            <p className="text-center font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-neutral-500">
              {cmW} × {cmH} cm — {proMode ? `Print Pro ${clampPrintWidthMm(style.pdfWidthMm)} mm trim` : "your chosen size"}
            </p>

            <div className="mt-9 grid grid-cols-[auto_1fr] items-center gap-6 border-t border-dashed border-neutral-300 pt-7">
              {framed("2cm", "min")}
              <div>
                <p className="font-display text-[13px] font-black uppercase tracking-tight">
                  Minimum check — 2.0 × {(2 * aspect).toFixed(1)} cm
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
