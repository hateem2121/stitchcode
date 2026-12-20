import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import { Download, Image as ImageIcon, Copy, ScanLine, Layers, Gauge, Printer, Sparkles, Share2, Search, FileText } from "lucide-react";
import type { QRMatrix } from "../lib/qr";
import {
  canvasToBlob,
  contrastRatio,
  downloadBlob,
  luminance,
  renderCanvas,
  renderSVG,
} from "../lib/qr";
import { renderPDF } from "../lib/pdf";
import { renderEPS } from "../lib/eps";
import {
  checkerboardClass,
  clampExportPx,
  clampPrintWidthMm,
  exportMargin,
  MAX_PRINT_WIDTH_MM,
  MIN_PRINT_WIDTH_MM,
  toExportRenderOptions,
  toRenderOptions,
  verifyQRCanvasDecode,
  type StyleState,
} from "../lib/style";
import { INLAY_AREA_SAFE, INLAY_AREA_WARN } from "../lib/qr";
import { WORST_BLOCK_BUDGET_PCT, type InlaySafety } from "../lib/qrSafety";
import { IndustrialCard, PassFail, Pill, SpecCell, Tele, useToast } from "./ui";

const SUBSTRATES = [
  { id: "white", label: "White", finish: "paper", cls: "sub-white", color: "#ffffff" },
  { id: "kraft", label: "Kraft", finish: "brown paper", cls: "sub-kraft", color: "#bd8a52" },
  { id: "knit", label: "Knit", finish: "soft fabric", cls: "sub-knit", color: "#dfe3e7" },
  { id: "cotton", label: "Cotton", finish: "t-shirt fabric", cls: "sub-cotton", color: "#efebe0" },
  { id: "nylon", label: "Nylon", finish: "jacket fabric", cls: "sub-nylon", color: "#d3d9e1" },
] as const;

const LOUPE_ZOOM = 3.2;
type SubstrateId = (typeof SUBSTRATES)[number]["id"];

interface Check {
  label: string;
  detail: string;
  pass: boolean;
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
}) {
  const toast = useToast();
  const hasValidationErrors = Boolean(validationErrors && validationErrors.length > 0);
  const effectiveMatrix = hasValidationErrors ? null : matrix;
  const [substrate, setSubstrate] = useState<SubstrateId>("white");
  const [sheet, setSheet] = useState(false);
  /* Real decode test state: results are tagged with the epoch (input set)
     they were produced for; "testing" is derived by comparing epochs, so no
     state needs to be written when a new scan starts. */
  const [decodeEpoch, setDecodeEpoch] = useState(0);
  const [decodeRes, setDecodeRes] = useState<{
    epoch: number;
    status: "pass" | "fail" | "error";
    ms?: number;
  } | null>(null);
  const decodeReq = useRef(0);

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
  const sub = SUBSTRATES.find((s) => s.id === substrate)!;
  const showCheckerboard = style.transparentBg && substrate === "white";

  /* style state → renderer options (merged-logo grid included) */
  const renderOpts = (bg: string) => toRenderOptions(style, logoGrid, logoN, bg);

  /* spec floor: every EXPORT (PNG/SVG/PDF/print sheet) carries at least the
     4-module quiet zone from ISO 18004. The live preview shows exactly what
     was built; downloads never violate the spec. */
  const exportOpts = () => toExportRenderOptions(style, logoGrid, logoN);

  /* Real decode test: render the exact export to a canvas and scan it back,
     confirming the payload round-trips. When transparentBg is enabled,
     composite over the active substrate colour so contrast is tested realistically. */
  useEffect(() => {
    if (!effectiveMatrix) return;
    const id = ++decodeReq.current;
    const epoch = decodeEpoch;
    const t = window.setTimeout(async () => {
      const result = await verifyQRCanvasDecode(effectiveMatrix, exportOpts(), payload, {
        px: 768,
        fallbackBg: sub.color,
      });
      if (decodeReq.current !== id) return;
      setDecodeRes({ epoch, ...result });
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveMatrix, style, logoGrid, logoN, payload, sub.color]);

  /* Bump the epoch during render whenever the scanned inputs change, so the
     previous result is derived stale immediately (no effect round-trip). */
  const effectiveSubColor = style.transparentBg ? sub.color : "";
  const [prevScanInputs, setPrevScanInputs] = useState({
    matrix: effectiveMatrix,
    style,
    logoGrid,
    logoN,
    payload,
    subColor: effectiveSubColor,
  });
  const scanInputsChanged =
    prevScanInputs.matrix !== effectiveMatrix ||
    prevScanInputs.style !== style ||
    prevScanInputs.logoGrid !== logoGrid ||
    prevScanInputs.logoN !== logoN ||
    prevScanInputs.payload !== payload ||
    prevScanInputs.subColor !== effectiveSubColor;
  if (scanInputsChanged) {
    setPrevScanInputs({
      matrix: effectiveMatrix,
      style,
      logoGrid,
      logoN,
      payload,
      subColor: effectiveSubColor,
    });
    setDecodeEpoch((e) => e + 1);
  }
  const liveEpoch = scanInputsChanged ? decodeEpoch + 1 : decodeEpoch;

  /* derived: pending while the newest epoch has no result */
  const decode =
    !effectiveMatrix || !decodeRes || decodeRes.epoch !== liveEpoch
      ? effectiveMatrix
        ? { status: "testing" as const }
        : null
      : { status: decodeRes.status, ms: decodeRes.ms };

  /* transparent-bg render so the code sits ON the substrate */
  const printedSVG = useMemo(
    () => (effectiveMatrix ? renderSVG(effectiveMatrix, renderOpts("transparent"), 640) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [effectiveMatrix, style, logoGrid, logoN],
  );
  
  // Sanitize SVG for defense-in-depth
  const printed = useMemo(() => sanitizeSvg(printedSVG), [printedSVG]);

  const subContrast = useMemo(
    () => (effectiveMatrix ? contrastRatio(style.fg, sub.color) : 0),
    [effectiveMatrix, style.fg, sub.color],
  );

  const checks = useMemo<Check[]>(() => {
    if (!effectiveMatrix) return [];
    const effectiveBg = style.transparentBg ? sub.color : style.bg;
    const ratio = contrastRatio(style.fg, effectiveBg);
    const polarity = luminance(style.fg) < luminance(effectiveBg);
    const list: Check[] = [
      {
        label: "Blank border",
        detail:
          style.margin >= 4
            ? "Enough empty space around the code"
            : "Not enough empty space — cameras may miss the code",
        pass: style.margin >= 4,
      },
      {
        label: "Dark vs light",
        detail: style.transparentBg
          ? ratio >= 4.5
            ? `Transparent export — checked against ${sub.label.toLowerCase()} preview (${ratio.toFixed(1)}:1); test on your real material`
            : `Transparent export is faint on ${sub.label.toLowerCase()} (${ratio.toFixed(1)}:1) — use a darker ink`
          : ratio >= 4.5
            ? "The code stands out clearly from the background"
            : "Too faint — make the code darker or the background lighter",
        pass: ratio >= 4.5,
      },
      {
        label: "Right way round",
        detail: polarity
          ? "Dark code on a light background — easy for cameras"
          : "Light code on dark — most phone cameras struggle with this",
        pass: polarity,
      },
      {
        /* scan distance rule of thumb: readable distance ≈ code width × 10,
           and modules should print ≥ 0.4 mm before ink spread closes gaps */
        label: "Print size",
        detail: (() => {
          const modules = effectiveMatrix.size + 2 * exportMargin(style.margin);
          const mmAt5cm = 50 / modules;
          const minCm = (modules * 0.4) / 10;
          return mmAt5cm >= 0.4
            ? `At 5 cm across, each square prints ${mmAt5cm.toFixed(2)} mm — comfortably scannable from ~50 cm`
            : `Needs ≥ ${minCm.toFixed(1)} cm across (at 5 cm the squares print only ${mmAt5cm.toFixed(2)} mm — below the 0.4 mm floor)`;
        })(),
        pass: 50 / (effectiveMatrix.size + 2 * exportMargin(style.margin)) >= 0.4,
      },
    ];
    if (style.logo) {
      const area = logoN > 0 ? (logoN * logoN) / (effectiveMatrix.size * effectiveMatrix.size) : 0;
      const areaPct = Math.round(area * 100);
      if (style.logoMode === "stitch") {
        list.push({
          label: "Your picture",
          detail:
            logoN > 0
              ? area > 0.6
                ? "It fills the whole code — still works, but big pictures scan best printed large"
                : "It sits under the code, so nothing important is covered — safe at any size"
              : "Adding your picture…",
          pass: true,
        });
      } else if (inlaySafety) {
        const okLogo = style.ec === "H" && inlaySafety.ok;
        const pct = Math.round(inlaySafety.worstBlockPct);
        list.push({
          label: "Your picture",
          detail: okLogo
            ? `Uses ${pct}% of weakest correction block (limit ${WORST_BLOCK_BUDGET_PCT}%)${
                inlayClamped ? " — auto-capped for scan safety" : ""
              }`
            : style.ec !== "H"
              ? "Set Safety level to Max, or switch to 'Behind the code'"
              : `Inlay ${inlaySafety.reason ?? "exceeds correction budget"}`,
          pass: okLogo,
        });
      } else {
        const okLogo = style.ec === "H" && area <= INLAY_AREA_SAFE;
        list.push({
          label: "Your picture",
          detail: okLogo
            ? logoN > 0
              ? `It uses ${areaPct}% of the code${
                  area > INLAY_AREA_WARN ? " — getting big, but still fine" : " — a comfy, safe size"
                }`
              : "Adding your picture…"
            : style.ec !== "H"
              ? "Set Safety level to Max, or switch to 'Behind the code'"
              : "It covers too much of the code — make the picture smaller",
          pass: okLogo,
        });
      }
    }
    if (payload.startsWith("http://")) {
      list.push({ label: "Link safety", detail: "Uses http, not https — phones will show a warning", pass: false });
    }
    list.push({
      label: "How busy it is",
      detail:
        effectiveMatrix.version <= 10
          ? "Nice and simple — scans fast, even when small"
          : effectiveMatrix.version <= 20
            ? "A fair bit going on — print it 3 cm wide or bigger"
            : "Very busy — print it large, and always test it first",
      pass: effectiveMatrix.version <= 20,
    });
    return list;
  }, [effectiveMatrix, style, payload, logoN, inlaySafety, inlayClamped, sub.color, sub.label]);

  const passed = checks.filter((c) => c.pass).length;
  /* fold the real decode test into the headline pass count */
  const totalChecks = checks.length + (decode ? 1 : 0);
  const totalPassed = passed + (decode?.status === "pass" ? 1 : 0);
  const verified =
    effectiveMatrix !== null && totalChecks > 0 && totalPassed === totalChecks;

  const safeExportPx = clampExportPx(style.exportPx);
  const safePdfWidthMm = clampPrintWidthMm(style.pdfWidthMm);
  const [mmDraft, setMmDraft] = useState(String(safePdfWidthMm));
  const [prevPdfWidthMm, setPrevPdfWidthMm] = useState(safePdfWidthMm);
  if (prevPdfWidthMm !== safePdfWidthMm) {
    setPrevPdfWidthMm(safePdfWidthMm);
    setMmDraft(String(safePdfWidthMm));
  }

  const commitPdfWidthMm = (raw: string) => {
    if (!setStyle) return;
    const parsed = parseInt(raw, 10);
    const next = Number.isFinite(parsed) ? clampPrintWidthMm(parsed) : safePdfWidthMm;
    setMmDraft(String(next));
    setStyle((s) => ({ ...s, pdfWidthMm: next }));
  };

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

  const onDownloadPdf = () => {
    if (!effectiveMatrix) return;
    try {
      const pdfBytes = renderPDF(effectiveMatrix, exportOpts(), {
        widthMm: safePdfWidthMm,
        cropMarks: style.pdfCropMarks,
      });
      const copy = new Uint8Array(pdfBytes.byteLength);
      copy.set(pdfBytes);
      downloadBlob(new Blob([copy], { type: "application/pdf" }), `${filenameBase}.pdf`);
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
      const copy = new Uint8Array(epsBytes.byteLength);
      copy.set(epsBytes);
      downloadBlob(new Blob([copy], { type: "application/postscript" }), `${filenameBase}.eps`);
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
    <div className="sticky top-0 z-40 sm:top-[76px] lg:top-[92px] space-y-4">
      <IndustrialCard id="preview" className="scroll-mt-32 lg:scroll-mt-24" stripe={verified ? "var(--t-ok)" : "var(--t-accent)"}>
        {/* header strip */}
        <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="pulse-dot h-2 w-2 rounded-full bg-ok" />
            <h2 className="font-display text-[15px] font-black tracking-tight text-ink">03 · Your QR code</h2>
          </div>
          {hasValidationErrors ? (
            <Tele tone="danger">fix errors to export</Tele>
          ) : effectiveMatrix && verified ? (
            <Tele tone="ok">✓ ready to scan</Tele>
          ) : effectiveMatrix && !verified ? (
            <Tele tone="warn">check the notes below</Tele>
          ) : null}
        </div>

        {/* substrate selector */}
        <div className="px-5 pt-3">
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
          className={`scan-sweep relative mx-5 mt-3 flex flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-ink px-5 pb-4 pt-2.5 ${
            showCheckerboard ? checkerboardClass(style.fg) : sub.cls
          }`}
        >
          <div className="relative z-[2] mb-2 flex w-full items-center justify-between gap-2">
            <span className="-rotate-1 border border-ink/25 bg-surface/90 px-2 py-[3px] font-mono text-micro font-bold uppercase tracking-[0.16em] text-ink-dim">
              {showCheckerboard ? "transparent · paper" : `on ${sub.label.toLowerCase()} · ${sub.finish}`}
            </span>
            {effectiveMatrix && (
              <button
                type="button"
                aria-pressed={loupeOn}
                aria-label={loupeOn ? "Turn off QR magnifier" : "Magnify QR code"}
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
            <div className="relative w-full max-w-[220px]">
              <div
                ref={scopeRef}
                role="img"
                aria-label={`Live QR code preview on ${sub.label.toLowerCase()} ${sub.finish} for ${payload.length > 80 ? `${payload.slice(0, 77)}…` : payload}`}
                className={`qr-pop qr-live ${loupeOn ? "touch-none cursor-crosshair" : ""}`}
                dangerouslySetInnerHTML={{ __html: printed }}
                onPointerDown={onScopeDown}
                onPointerMove={onScopeMove}
                onPointerLeave={onScopeLeave}
              />
              {lens && (
                <div
                  data-testid="qr-loupe-lens"
                  className={`pointer-events-none absolute left-0 top-0 z-20 h-[132px] w-[132px] overflow-hidden rounded-full border-[1.5px] border-ink shadow-brutal ${
                    showCheckerboard ? checkerboardClass(style.fg) : ""
                  }`}
                  style={
                    showCheckerboard
                      ? { transform: `translate3d(${lens.x - 66}px, ${lens.y - 66}px, 0)` }
                      : {
                          transform: `translate3d(${lens.x - 66}px, ${lens.y - 66}px, 0)`,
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
                      transform: `translate3d(${66 - lens.x * LOUPE_ZOOM}px, ${66 - lens.y * LOUPE_ZOOM}px, 0)`,
                    }}
                    dangerouslySetInnerHTML={{ __html: printed }}
                  />
                  <span className="absolute left-1/2 top-1/2 h-[15px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                  <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[15px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                </div>
              )}
              {loupeOn ? (
                <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] rounded bg-surface/85 px-1.5 py-0.5 font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-dim">
                  tap or drag to move
                </span>
              ) : (
                finePointer &&
                !lens && (
                  <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] rounded bg-surface/85 px-1.5 py-0.5 font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-dim">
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
                    Fix the highlighted fields above to generate your code.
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

        {/* export */}
        <div className="px-5 py-4">
          <div className="space-y-2.5">
            {/* Row 1: Primary downloads */}
            <div className="grid grid-cols-2 gap-2.5">
              <Pill onClick={onDownloadPng} disabled={!effectiveMatrix} className="w-full px-3!">
                <Download size={15} aria-hidden="true" /> Save image
              </Pill>
              <Pill variant="dark" onClick={onDownloadSvg} disabled={!effectiveMatrix} className="w-full px-3!">
                <ImageIcon size={15} aria-hidden="true" /> Save SVG
              </Pill>
            </div>
            {/* Row 2: Utility pills (Copy PNG, Copy SVG, Print it, optional Share) */}
            <div className={`grid gap-2 ${canShare ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
              <Pill
                variant="ghost"
                onClick={onCopy}
                disabled={!effectiveMatrix}
                title="Copy to clipboard"
                aria-label="Copy QR code to clipboard"
                className="w-full px-2.5! py-2! text-[11px]!"
              >
                <Copy size={13} aria-hidden="true" /> Copy PNG
              </Pill>
              <Pill
                variant="ghost"
                onClick={onCopySvg}
                disabled={!effectiveMatrix}
                title="Copy SVG markup to clipboard"
                aria-label="Copy SVG to clipboard"
                className="w-full px-2.5! py-2! text-[11px]!"
              >
                <Copy size={13} aria-hidden="true" /> Copy SVG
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
                    aria-label="Print QR code"
                    className="w-full px-2.5! py-2! text-[11px]!"
                  >
                    <Printer size={13} aria-hidden="true" /> Print it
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
                  className="w-full px-2.5! py-2! text-[11px]!"
                >
                  <Share2 size={13} aria-hidden="true" /> Share
                </Pill>
              )}
            </div>
          </div>
          {proMode && (
            <div className="mt-3 rounded-[12px] border-[1.5px] border-ink/25 bg-surface2/55 p-3">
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
                  <div className="mt-2.5 flex flex-wrap items-center gap-1">
                    {[25, 35, 50, 75, 100].map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setStyle((s) => ({ ...s, pdfWidthMm: mm }))}
                        aria-pressed={safePdfWidthMm === mm}
                        className={`min-h-[26px] rounded-full border-[1.5px] px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                          safePdfWidthMm === mm
                            ? "border-ink bg-ink text-bg"
                            : "border-line bg-surface text-ink-muted hover:border-ink hover:text-ink"
                        }`}
                      >
                        {mm}mm
                      </button>
                    ))}
                    <div className="ml-auto inline-flex items-center rounded-[8px] border-[1.5px] border-ink bg-surface px-1.5 py-0.5 shadow-brutal-sm focus-within:outline-2 focus-within:outline-ink focus-within:outline-offset-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={MIN_PRINT_WIDTH_MM}
                        max={MAX_PRINT_WIDTH_MM}
                        step={1}
                        value={mmDraft}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setMmDraft(raw);
                          const parsed = parseInt(raw, 10);
                          if (Number.isFinite(parsed)) {
                            if (parsed >= MIN_PRINT_WIDTH_MM && parsed <= MAX_PRINT_WIDTH_MM) {
                              setStyle((s) => ({ ...s, pdfWidthMm: parsed }));
                            } else if (parsed > MAX_PRINT_WIDTH_MM) {
                              setStyle((s) => ({ ...s, pdfWidthMm: MAX_PRINT_WIDTH_MM }));
                            }
                          }
                        }}
                        onBlur={() => commitPdfWidthMm(mmDraft)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitPdfWidthMm(mmDraft);
                        }}
                        aria-label="Custom print width in millimeters"
                        className="w-8 bg-transparent p-0 text-right font-mono text-[11px] font-bold text-ink focus:outline-none"
                      />
                      <span className="ml-0.5 font-mono text-[10px] font-bold text-ink-muted">mm</span>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-end">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink-dim">
                      <input
                        type="checkbox"
                        checked={style.pdfCropMarks}
                        onChange={(e) =>
                          setStyle((s) => ({ ...s, pdfCropMarks: e.target.checked }))
                        }
                        className="h-3.5 w-3.5 accent-[var(--t-accent)]"
                      />
                      Crop marks + 3mm bleed
                    </label>
                  </div>
                </>
              )}
            </div>
          )}
          {style.margin < 4 && (
            <p
              role="note"
              className="mt-2.5 rounded-[10px] border border-warn/45 bg-warn/10 px-3 py-2 text-[11px] font-bold leading-snug text-warn"
            >
              Preview shows {style.margin} {style.margin === 1 ? "square" : "squares"} — saved files always keep at least a 4-square blank border for scan safety.
            </p>
          )}
          {effectiveMatrix && (
            <p className="mt-2.5 flex items-center justify-between text-[10.5px] font-semibold text-ink-muted">
              <span>
                Prints about <span className="font-bold text-ink-dim">{printCm} cm</span> wide
              </span>
              <span className={Number(printCm) < 2 ? "font-bold text-danger" : "font-bold text-ok"}>
                {Number(printCm) < 2 ? "too small — make it bigger" : "big enough to scan ✓"}
              </span>
            </p>
          )}
        </div>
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
      <RadixDialog.Overlay className="print-backdrop fixed inset-0 z-[100] bg-scrim backdrop-blur-[2px]" />
      <RadixDialog.Content
        onClick={(e) => {
          if (e.target === e.currentTarget) onOpenChange(false);
        }}
        className="print-overlay fixed inset-0 z-[100] overflow-y-auto px-4 py-10 focus-visible:outline-none"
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
