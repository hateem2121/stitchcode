import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import DOMPurify from "dompurify";
import { decodeQR } from "../lib/decode";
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
  FolderArchive,
  X,
} from "lucide-react";
import type { BulkExportFormat, BulkExportProgress } from "../lib/bulk";
import type { QRMatrix } from "../lib/qr";
import {
  canvasToBlob,
  contrastRatio,
  downloadBlob,
  luminance,
  renderCanvas,
  renderSVG,
} from "../lib/qr";
import { toRenderOptions, type StyleState } from "../lib/style";
import { INLAY_AREA_SAFE, INLAY_AREA_WARN } from "../lib/qr";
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

export interface BulkPreviewProps {
  activeRowNumber: number | null;
  activeLabel: string | null;
  totalRows: number;
  validCount: number;
  errorCount: number;
  skippedCount: number;
  exporting: boolean;
  exportFormat: BulkExportFormat | null;
  progress: BulkExportProgress | null;
  onExportZip: (format: BulkExportFormat) => void;
  onCancelExport: () => void;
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
  bulk,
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
  /** present when Workbench is in Bulk mode */
  bulk?: BulkPreviewProps;
}) {
  const toast = useToast();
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

  /* style state → renderer options (merged-logo grid included) */
  const renderOpts = (bg: string) => toRenderOptions(style, logoGrid, logoN, bg);

  /* spec floor: every EXPORT (PNG/SVG/print sheet) carries at least the
     4-module quiet zone from ISO 18004. The live preview shows exactly what
     was built; downloads never violate the spec. */
  const exportOpts = () => {
    const o = renderOpts(style.bg);
    return { ...o, margin: Math.max(4, o.margin) };
  };

  /* Real decode test: render the exact export to a canvas and scan it back,
     confirming the payload round-trips. Debounced + request-id guarded. */
  useEffect(() => {
    if (!matrix) return;
    const id = ++decodeReq.current;
    const epoch = decodeEpoch;
    const t = window.setTimeout(async () => {
      try {
        const canvas = await renderCanvas(matrix, exportOpts(), 768);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          if (decodeReq.current === id) setDecodeRes({ epoch, status: "error" });
          return;
        }
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const t0 = performance.now();
        const decoded = await decodeQR(imageData);
        if (decodeReq.current !== id) return;
        setDecodeRes(
          decoded === payload
            ? { epoch, status: "pass", ms: Math.max(1, Math.round(performance.now() - t0)) }
            : { epoch, status: "fail" },
        );
      } catch {
        if (decodeReq.current === id) setDecodeRes({ epoch, status: "error" });
      }
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matrix, style, logoGrid, logoN, payload]);

  /* Bump the epoch during render whenever the scanned inputs change, so the
     previous result is derived stale immediately (no effect round-trip). */
  const [prevScanInputs, setPrevScanInputs] = useState({ matrix, style, logoGrid, logoN, payload });
  const scanInputsChanged =
    prevScanInputs.matrix !== matrix ||
    prevScanInputs.style !== style ||
    prevScanInputs.logoGrid !== logoGrid ||
    prevScanInputs.logoN !== logoN ||
    prevScanInputs.payload !== payload;
  if (scanInputsChanged) {
    setPrevScanInputs({ matrix, style, logoGrid, logoN, payload });
    setDecodeEpoch((e) => e + 1);
  }
  const liveEpoch = scanInputsChanged ? decodeEpoch + 1 : decodeEpoch;

  /* derived: pending while the newest epoch has no result */
  const decode =
    !matrix || !decodeRes || decodeRes.epoch !== liveEpoch
      ? matrix
        ? { status: "testing" as const }
        : null
      : { status: decodeRes.status, ms: decodeRes.ms };

  /* transparent-bg render so the code sits ON the substrate */
  const printedSVG = useMemo(
    () => (matrix ? renderSVG(matrix, renderOpts("transparent"), 640) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [matrix, style, logoGrid, logoN],
  );
  
  // Sanitize SVG with DOMPurify for defense-in-depth
  const printed = useMemo(() => 
    printedSVG ? DOMPurify.sanitize(printedSVG, { USE_PROFILES: { svg: true, svgFilters: true } }) : "",
    [printedSVG]
  );

  const subContrast = useMemo(
    () => (matrix ? contrastRatio(style.fg, sub.color) : 0),
    [matrix, style.fg, sub.color],
  );

  const checks = useMemo<Check[]>(() => {
    if (!matrix) return [];
    const ratio = contrastRatio(style.fg, style.bg);
    const polarity = luminance(style.fg) < luminance(style.bg);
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
        detail:
          ratio >= 4.5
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
          const modules = matrix.size + 2 * Math.max(4, style.margin);
          const mmAt5cm = 50 / modules;
          const minCm = (modules * 0.4) / 10;
          return mmAt5cm >= 0.4
            ? `At 5 cm across, each square prints ${mmAt5cm.toFixed(2)} mm — comfortably scannable from ~50 cm`
            : `Needs ≥ ${minCm.toFixed(1)} cm across (at 5 cm the squares print only ${mmAt5cm.toFixed(2)} mm — below the 0.4 mm floor)`;
        })(),
        pass: 50 / (matrix.size + 2 * Math.max(4, style.margin)) >= 0.4,
      },
    ];
    if (style.logo) {
      const area = logoN > 0 ? (logoN * logoN) / (matrix.size * matrix.size) : 0;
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
        matrix.version <= 10
          ? "Nice and simple — scans fast, even when small"
          : matrix.version <= 20
            ? "A fair bit going on — print it 3 cm wide or bigger"
            : "Very busy — print it large, and always test it first",
      pass: matrix.version <= 20,
    });
    return list;
  }, [matrix, style, payload, logoN]);

  const passed = checks.filter((c) => c.pass).length;
  /* fold the real decode test into the headline pass count */
  const totalChecks = checks.length + (decode ? 1 : 0);
  const totalPassed = passed + (decode?.status === "pass" ? 1 : 0);
  const verified =
    matrix !== null && totalChecks > 0 && totalPassed === totalChecks;

  const modulePx = matrix ? style.exportPx / (matrix.size + style.margin * 2) : 0;
  const printCm = ((style.exportPx / 300) * 2.54).toFixed(1);

  const doPng = async (): Promise<Blob | null> => {
    if (!matrix) return null;
    const canvas = await renderCanvas(matrix, exportOpts(), style.exportPx);
    return canvasToBlob(canvas);
  };

  const onDownloadPng = async () => {
    try {
      const blob = await doPng();
      if (!blob) return;
      downloadBlob(blob, `${filenameBase}.png`);
      toast("success", `PNG saved at ${style.exportPx} × ${style.exportPx}px`);
    } catch {
      toast("error", "PNG export failed — try again");
    }
  };

  const onDownloadSvg = () => {
    if (!matrix) return;
    const blob = new Blob([renderSVG(matrix, exportOpts(), style.exportPx)], {
      type: "image/svg+xml",
    });
    downloadBlob(blob, `${filenameBase}.svg`);
    toast("success", "SVG saved — it stays sharp at any size");
  };

  const onCopy = async () => {
    try {
      const blob = await doPng();
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast("success", "Image copied to clipboard");
    } catch {
      toast("error", "Clipboard blocked — use Download instead");
    }
  };

  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const onShare = async () => {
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
      <IndustrialCard id="preview" stripe={verified ? "var(--t-ok)" : "var(--t-accent)"}>
        {/* header strip */}
        <div className="flex items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="pulse-dot h-2 w-2 rounded-full bg-ok" />
            <h2 className="font-display text-[15px] font-black tracking-tight text-ink">
              {bulk ? "03 · Batch proof & ZIP" : "03 · Your QR code"}
            </h2>
          </div>
          {matrix && verified && <Tele tone="ok">✓ ready to scan</Tele>}
          {matrix && !verified && <Tele tone="warn">check the notes below</Tele>}
        </div>

        {/* active bulk row indicator */}
        {bulk && (
          <div className="flex items-center justify-between gap-2 border-b border-line-soft bg-accent/10 px-5 py-2 font-mono text-[10.5px] font-bold text-ink-dim">
            <span className="truncate">
              {bulk.activeRowNumber != null
                ? `Proofing row #${bulk.activeRowNumber} of ${bulk.totalRows}${bulk.activeLabel ? ` · ${bulk.activeLabel}` : ""}`
                : "Paste a list or upload a CSV in step 01"}
            </span>
            <span className="shrink-0 text-ok">{bulk.validCount} ready</span>
          </div>
        )}

        {/* substrate selector */}
        <div className="px-5 pt-4">
          <span className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">
            <Layers size={12} /> See it on…
          </span>
          <div className="flex flex-wrap gap-1.5">
            {SUBSTRATES.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={substrate === s.id}
                onClick={() => setSubstrate(s.id)}
                className={`flex min-h-[28px] items-center gap-1.5 rounded-full border-[1.5px] py-1 pl-1 pr-2.5 text-[10.5px] font-extrabold transition-all ${
                  substrate === s.id
                    ? "border-ink bg-ink text-bg shadow-brutal-accent"
                    : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                }`}
              >
                <span className={`h-4 w-4 rounded-full border border-ink/40 ${s.cls}`} />
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* QR viewport on substrate */}
        <div
          className={`scan-sweep relative mx-5 mt-3.5 flex flex-col items-center justify-center overflow-hidden rounded-[12px] border-[1.5px] border-ink px-5 pb-6 pt-3.5 ${sub.cls}`}
        >
          <div className="relative z-[2] mb-3 flex w-full items-center justify-between gap-2">
            <span className="-rotate-1 border border-ink/25 bg-surface/90 px-2 py-[3px] font-mono text-[8.5px] font-bold uppercase tracking-[0.16em] text-ink-dim">
              on {sub.label.toLowerCase()} · {sub.finish}
            </span>
            {matrix && (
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
          {matrix ? (
            <div className="relative w-full max-w-[300px]">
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
                  className="pointer-events-none absolute z-20 h-[132px] w-[132px] overflow-hidden rounded-full border-[1.5px] border-ink shadow-brutal"
                  style={{ left: lens.x - 66, top: lens.y - 66, background: sub.color }}
                  aria-hidden
                >
                  <div
                    className="qr-live absolute"
                    style={{ width: lens.w * LOUPE_ZOOM, left: 66 - lens.x * LOUPE_ZOOM, top: 66 - lens.y * LOUPE_ZOOM }}
                    dangerouslySetInnerHTML={{ __html: printed }}
                  />
                  <span className="absolute left-1/2 top-1/2 h-[15px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                  <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[15px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
                </div>
              )}
              {loupeOn ? (
                <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                  tap or drag to move
                </span>
              ) : (
                finePointer &&
                !lens && (
                  <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                    hover to magnify
                  </span>
                )
              )}
            </div>
          ) : (
            <div className="flex aspect-square w-full max-w-[300px] flex-col items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-dashed border-ink/30 bg-surface/70 text-center backdrop-blur-[1px]">
              <ScanLine size={28} className="text-accent2" />
              {validationErrors && validationErrors.length > 0 ? (
                <div className="flex flex-col items-center gap-1 px-8" role="alert">
                  {validationErrors.slice(0, 2).map((e) => (
                    <p key={e} className="text-[13px] font-bold text-ink-dim">
                      {e}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="px-8 text-[13px] font-bold text-ink-dim">
                  {payload
                    ? "That's too much to fit! Shorten what you're sharing, or turn the Safety level down a little."
                    : "Fill in the form and your code appears here instantly."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* 2×2 spec grid */}
        {matrix && (
          <div className="grid grid-cols-2 gap-2 px-5 pt-4">
            <SpecCell
              label="Size when saved"
              value={`${style.exportPx} px`}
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
        {matrix && (
          <div
            aria-live="polite"
            className="mx-5 mt-4 overflow-hidden rounded-[12px] border-[1.5px] border-line"
          >
            <div className="flex items-center justify-between border-b-[1.5px] border-line bg-surface2/60 px-4 py-2">
              <span className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.12em] text-ink-muted">
                <Gauge size={12} /> Scan checks
              </span>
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
            </div>
            <ul className="divide-y divide-line-soft bg-surface">
              {/* real decode test — we actually scan the rendered code back */}
              {decode && (
                <li className="flex items-center gap-3 bg-surface2/40 px-4 py-2">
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
                </li>
              )}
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
          </div>
        )}

        {/* export */}
        <div className="p-5">
          {bulk ? (
            <div className="space-y-3">
              <div className="flex flex-col gap-2.5">
                <Pill
                  onClick={() => bulk.onExportZip("png")}
                  disabled={bulk.validCount === 0 || bulk.exporting}
                  className="w-full"
                >
                  <FolderArchive size={15} aria-hidden="true" /> Download ZIP (PNG)
                </Pill>
                <Pill
                  variant="dark"
                  onClick={() => bulk.onExportZip("svg")}
                  disabled={bulk.validCount === 0 || bulk.exporting}
                  className="w-full"
                >
                  <FolderArchive size={15} aria-hidden="true" /> Download ZIP (SVG)
                </Pill>
              </div>

              {bulk.exporting && bulk.progress && (
                <div className="space-y-2 rounded-[10px] border-[1.5px] border-ink bg-surface2/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-bold text-ink">
                      {bulk.progress.phase === "packaging"
                        ? "Packaging ZIP archive…"
                        : `Rendering ${bulk.progress.completed} of ${bulk.progress.total} (${bulk.exportFormat?.toUpperCase() ?? ""})…`}
                    </span>
                    <button
                      type="button"
                      onClick={bulk.onCancelExport}
                      className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-danger transition-colors hover:bg-danger hover:text-white"
                    >
                      <X size={11} aria-hidden="true" /> Cancel
                    </button>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Batch ZIP export progress"
                    aria-valuemin={0}
                    aria-valuemax={Math.max(1, bulk.progress.total)}
                    aria-valuenow={bulk.progress.completed}
                    className="h-2 w-full overflow-hidden rounded-full border border-ink/40 bg-surface"
                  >
                    <div
                      className="h-full bg-accent transition-[width] duration-150"
                      style={{
                        width: `${
                          bulk.progress.total > 0
                            ? Math.round((bulk.progress.completed / bulk.progress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <p className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-semibold text-ink-muted">
                <span>
                  Exports <span className="font-bold text-ink-dim">{bulk.validCount}</span>{" "}
                  {bulk.validCount === 1 ? "code" : "codes"} + <span className="font-mono">manifest.csv</span>
                </span>
                {(bulk.errorCount > 0 || bulk.skippedCount > 0) && (
                  <span className="font-bold text-warn">
                    {[
                      bulk.errorCount > 0 ? `${bulk.errorCount} invalid` : null,
                      bulk.skippedCount > 0 ? `${bulk.skippedCount} skipped` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}{" "}
                    excluded
                  </span>
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Pill onClick={onDownloadPng} disabled={!matrix} className="flex-1">
                  <Download size={15} aria-hidden="true" /> Save image
                </Pill>
                <Pill variant="dark" onClick={onDownloadSvg} disabled={!matrix} className="flex-1">
                  <ImageIcon size={15} aria-hidden="true" /> Save SVG
                </Pill>
                <Pill
                  variant="ghost"
                  onClick={onCopy}
                  disabled={!matrix}
                  title="Copy to clipboard"
                  aria-label="Copy QR code to clipboard"
                  className="!px-4"
                >
                  <Copy size={15} aria-hidden="true" />
                </Pill>
                {canShare && (
                  <Pill
                    variant="ghost"
                    onClick={onShare}
                    disabled={!matrix}
                    title="Send to a friend"
                    aria-label="Share QR code"
                    className="!px-4"
                  >
                    <Share2 size={15} aria-hidden="true" />
                  </Pill>
                )}
                <Pill
                  variant="ghost"
                  onClick={() => setSheet(true)}
                  disabled={!matrix}
                  title="Open a ready-to-print sheet"
                  aria-label="Print QR code"
                >
                  <Printer size={15} aria-hidden="true" /> <span className="hidden sm:inline">Print it</span>
                </Pill>
              </div>
              {matrix && (
                <p className="mt-2.5 flex items-center justify-between text-[10.5px] font-semibold text-ink-muted">
                  <span>
                    Prints about <span className="font-bold text-ink-dim">{printCm} cm</span> wide
                  </span>
                  <span className={Number(printCm) < 2 ? "font-bold text-danger" : "font-bold text-ok"}>
                    {Number(printCm) < 2 ? "too small — make it bigger" : "big enough to scan ✓"}
                  </span>
                </p>
              )}
            </>
          )}
        </div>
      </IndustrialCard>

      {matrix && (
        <PrintSheet
          open={sheet}
          onOpenChange={setSheet}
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
    <div className="print-qr-frame relative min-w-0 max-w-full" key={key}>
      {TICKS.map((t) => (
        <span key={t} className={`pointer-events-none absolute h-3.5 w-3.5 border-neutral-400 ${t}`} />
      ))}
      <div className="print-qr qr-live max-w-full" style={{ width }} dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );

  /* Radix Dialog: real focus trap + focus restore + Escape handling */
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="print-backdrop fixed inset-0 z-[100] bg-ink/70 backdrop-blur-[2px]" />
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
