import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { decodeQR } from "./decode";
import type { QRMatrix } from "./qr";
import {
  canvasToBlob,
  contrastRatio,
  downloadBlob,
  INLAY_AREA_SAFE,
  INLAY_AREA_WARN,
  luminance,
  renderCanvas,
  renderSVG,
} from "./qr";
import { toRenderOptions, type StyleState } from "./style";
import { useToast } from "../components/ui";

export const SUBSTRATES = [
  { id: "white", label: "White", finish: "paper", cls: "sub-white", color: "#ffffff" },
  { id: "kraft", label: "Kraft", finish: "brown paper", cls: "sub-kraft", color: "#bd8a52" },
  { id: "knit", label: "Knit", finish: "soft fabric", cls: "sub-knit", color: "#dfe3e7" },
  { id: "cotton", label: "Cotton", finish: "t-shirt fabric", cls: "sub-cotton", color: "#efebe0" },
  { id: "nylon", label: "Nylon", finish: "jacket fabric", cls: "sub-nylon", color: "#d3d9e1" },
] as const;

export type SubstrateId = (typeof SUBSTRATES)[number]["id"];

export interface ScanCheck {
  label: string;
  detail: string;
  pass: boolean;
}

export function useQrPreview({
  payload,
  matrix,
  style,
  filenameBase,
  logoGrid,
  logoN,
  enabled = true,
}: {
  payload: string;
  matrix: QRMatrix | null;
  style: StyleState;
  filenameBase: string;
  logoGrid: Uint8Array | null;
  logoN: number;
  enabled?: boolean;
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
    if (!enabled || !matrix) return;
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
  }, [enabled, matrix, style, logoGrid, logoN, payload]);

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
    () => (enabled && matrix ? renderSVG(matrix, renderOpts("transparent"), 640) : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, matrix, style, logoGrid, logoN],
  );

  // Sanitize SVG with DOMPurify for defense-in-depth
  const printed = useMemo(
    () =>
      printedSVG
        ? DOMPurify.sanitize(printedSVG, { USE_PROFILES: { svg: true, svgFilters: true } })
        : "",
    [printedSVG],
  );

  const subContrast = useMemo(
    () => (matrix ? contrastRatio(style.fg, sub.color) : 0),
    [matrix, style.fg, sub.color],
  );

  const checks = useMemo<ScanCheck[]>(() => {
    if (!matrix) return [];
    const ratio = contrastRatio(style.fg, style.bg);
    const polarity = luminance(style.fg) < luminance(style.bg);
    const list: ScanCheck[] = [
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
      list.push({
        label: "Link safety",
        detail: "Uses http, not https — phones will show a warning",
        pass: false,
      });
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
  const verified = matrix !== null && totalChecks > 0 && totalPassed === totalChecks;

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

  return {
    substrate,
    setSubstrate,
    sub,
    sheet,
    setSheet,
    decode,
    checks,
    totalPassed,
    totalChecks,
    verified,
    printed,
    subContrast,
    modulePx,
    printCm,
    canShare,
    onDownloadPng,
    onDownloadSvg,
    onCopy,
    onShare,
  };
}

export type QrPreviewState = ReturnType<typeof useQrPreview>;
