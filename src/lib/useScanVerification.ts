import { useEffect, useMemo, useRef, useState } from "react";
import { contrastRatio, luminance, type QRMatrix } from "./qr";
import { classifyLogoSafety, type InlaySafety } from "./qrSafety";
import { computeIso15415Grade, type Iso15415Report } from "./isoGrade";
import {
  clampExportPx,
  clampPrintWidthMm,
  exportMargin,
  toExportRenderOptions,
  verifyQRCanvasDecode,
  type StyleState,
} from "./style";

export const SUBSTRATES = [
  { id: "white", label: "White", finish: "paper", cls: "sub-white", color: "#ffffff" },
  { id: "kraft", label: "Kraft", finish: "brown paper", cls: "sub-kraft", color: "#bd8a52" },
  { id: "knit", label: "Knit", finish: "soft fabric", cls: "sub-knit", color: "#dfe3e7" },
  { id: "cotton", label: "Cotton", finish: "t-shirt fabric", cls: "sub-cotton", color: "#efebe0" },
  { id: "nylon", label: "Nylon", finish: "jacket fabric", cls: "sub-nylon", color: "#d3d9e1" },
] as const;

export type SubstrateId = (typeof SUBSTRATES)[number]["id"];
export type Substrate = (typeof SUBSTRATES)[number];

export interface ScanCheck {
  label: string;
  detail: string;
  pass: boolean;
}

export type DecodeStatus =
  | { status: "testing"; ms?: undefined }
  | { status: "pass" | "fail" | "error"; ms?: number }
  | null;

export interface ScanVerification {
  substrate: Substrate;
  checks: ScanCheck[];
  decode: DecodeStatus;
  passed: number;
  totalChecks: number;
  totalPassed: number;
  verified: boolean;
  /** True while static checks pass and debounced decode is running (avoids false-alarm flicker). */
  verifying: boolean;
  subContrast: number;
  isoGrade: Iso15415Report | null;
  targetWidthMm: number;
}

export interface UseScanVerificationParams {
  payload: string;
  matrix: QRMatrix | null;
  style: StyleState;
  logoGrid: Uint8Array | null;
  logoN: number;
  substrate: SubstrateId;
  inlaySafety?: InlaySafety | null;
  inlayClamped?: boolean;
  /** True when in Print Pro mode so physical X-dimension checks sync to `style.pdfWidthMm`. */
  proMode?: boolean;
  /** Set false when reusing verification state computed by a parent component. */
  enabled?: boolean;
}

export function getSubstrate(id: SubstrateId): Substrate {
  return SUBSTRATES.find((s) => s.id === id) ?? SUBSTRATES[0];
}

/**
 * Compute a version-adaptive live decode canvas size targeting 5 px/module,
 * clamped to [320, 768] px so small QR codes avoid oversized main-thread
 * rasterisation while dense codes (V32–V40) keep the 768 px ceiling.
 */
export function liveDecodePx(matrixSize: number, margin: number): number {
  return Math.min(768, Math.max(320, (matrixSize + 2 * exportMargin(margin)) * 5));
}

export function useScanVerification({
  payload,
  matrix,
  style,
  logoGrid,
  logoN,
  substrate,
  inlaySafety,
  inlayClamped,
  proMode = false,
  enabled = true,
}: UseScanVerificationParams): ScanVerification {
  const sub = getSubstrate(substrate);
  const effectiveMatrix = enabled ? matrix : null;
  const targetWidthMm = proMode
    ? clampPrintWidthMm(style.pdfWidthMm)
    : (clampExportPx(style.exportPx) / 300) * 25.4;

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

  const decodeFallbackBg = effectiveSubColor || "#ffffff";
  /* Real decode test: render the exact export to a canvas and scan it back,
     confirming the payload round-trips. When transparentBg is enabled,
     composite over the active substrate colour so contrast is tested realistically. */
  useEffect(() => {
    if (!effectiveMatrix) return;
    const id = ++decodeReq.current;
    const epoch = liveEpoch;
    const t = window.setTimeout(async () => {
      const result = await verifyQRCanvasDecode(
        effectiveMatrix,
        toExportRenderOptions(style, logoGrid, logoN),
        payload,
        {
          px: liveDecodePx(effectiveMatrix.size, style.margin),
          fallbackBg: decodeFallbackBg,
        },
      );
      if (decodeReq.current !== id) return;
      setDecodeRes({ epoch, ...result });
    }, 450);
    return () => window.clearTimeout(t);
  }, [effectiveMatrix, style, logoGrid, logoN, payload, decodeFallbackBg, liveEpoch]);

  /* derived: pending while the newest epoch has no result */
  const decode: DecodeStatus =
    !effectiveMatrix || !decodeRes || decodeRes.epoch !== liveEpoch
      ? effectiveMatrix
        ? { status: "testing" as const }
        : null
      : { status: decodeRes.status, ms: decodeRes.ms };

  const effectiveBg = style.transparentBg ? sub.color : style.bg;
  const subContrast = useMemo(
    () => (effectiveMatrix ? contrastRatio(style.fg, effectiveBg) : 0),
    [effectiveMatrix, style.fg, effectiveBg],
  );

  const checks = useMemo<ScanCheck[]>(() => {
    if (!effectiveMatrix) return [];
    const ratio = contrastRatio(style.fg, effectiveBg);
    const polarity = luminance(style.fg) < luminance(effectiveBg);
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
        detail: style.transparentBg
          ? ratio >= 4.5
            ? `Transparent export — checked against ${sub.label.toLowerCase()} preview (${ratio.toFixed(1)}:1); test on your real material`
            : `Transparent export is faint on ${sub.label.toLowerCase()} (${ratio.toFixed(1)}:1) — use a darker ink`
          : ratio >= 4.5
            ? `The code stands out clearly from the background (${ratio.toFixed(1)}:1)`
            : `Too faint (${ratio.toFixed(1)}:1) — make the code darker or the background lighter`,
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
        /* Synced to active export target (pdfWidthMm in Print Pro, 300-DPI width in Studio) */
        label: "Print size",
        detail: (() => {
          const modules = effectiveMatrix.size + 2 * exportMargin(style.margin);
          const xDimMm = targetWidthMm / modules;
          const minCm = (modules * 0.4) / 10;
          const widthLabel = proMode ? `${Math.round(targetWidthMm)} mm` : `${(targetWidthMm / 10).toFixed(1)} cm`;
          return xDimMm >= 0.4
            ? `At ${widthLabel} wide, each square prints ${xDimMm.toFixed(2)} mm — comfortably scannable from ~${Math.round(targetWidthMm)} cm`
            : `Needs ≥ ${minCm.toFixed(1)} cm across (at ${widthLabel} squares print only ${xDimMm.toFixed(2)} mm — below the 0.40 mm floor)`;
        })(),
        pass: targetWidthMm / (effectiveMatrix.size + 2 * exportMargin(style.margin)) >= 0.4,
      },
    ];
    if (style.logo) {
      const areaPct =
        logoN > 0
          ? ((logoN * logoN) / (effectiveMatrix.size * effectiveMatrix.size)) * 100
          : null;
      const logoSafety = classifyLogoSafety({
        logoMode: style.logoMode,
        ec: style.ec,
        inlaySafety,
        inlayClamped,
        areaPct,
      });
      list.push({
        label: "Your picture",
        detail: logoSafety.message,
        pass: logoSafety.pass,
      });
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
        effectiveMatrix.version <= 10
          ? "Nice and simple — scans fast, even when small"
          : effectiveMatrix.version <= 20
            ? "A fair bit going on — print it 3 cm wide or bigger"
            : "Very busy — print it large, and always test it first",
      pass: effectiveMatrix.version <= 20,
    });
    return list;
  }, [effectiveMatrix, style, payload, logoN, inlaySafety, inlayClamped, effectiveBg, sub.label, targetWidthMm, proMode]);

  const passed = checks.filter((c) => c.pass).length;
  /* fold the real decode test into the headline pass count */
  const totalChecks = checks.length + (decode ? 1 : 0);
  const totalPassed = passed + (decode?.status === "pass" ? 1 : 0);
  const verified =
    effectiveMatrix !== null && totalChecks > 0 && totalPassed === totalChecks;
  const verifying =
    effectiveMatrix !== null && passed === checks.length && decode?.status === "testing";

  const isoGrade = useMemo(
    () =>
      effectiveMatrix
        ? computeIso15415Grade({
            matrix: effectiveMatrix,
            style,
            substrateId: sub.id,
            substrateColor: sub.color,
            targetWidthMm,
            decodeStatus: decode?.status ?? null,
            inlaySafety,
          })
        : null,
    [effectiveMatrix, style, sub.id, sub.color, targetWidthMm, decode?.status, inlaySafety],
  );

  return {
    substrate: sub,
    checks,
    decode,
    passed,
    totalChecks,
    totalPassed,
    verified,
    verifying,
    subContrast,
    isoGrade,
    targetWidthMm,
  };
}
