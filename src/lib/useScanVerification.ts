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

export interface PrintRulerPreset {
  id: "card" | "hangtag" | "poster";
  label: string;
  widthCm: number;
  widthMm: number;
  status: "ok" | "warn" | "risk";
}

export type EffectiveVerdict = "ready" | "verifying" | "caution" | "risk";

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
  /** Minimum physical print width in cm for reliable scanning at 0.40 mm/module. */
  minSafePrintCm: number;
  /** Minimum PNG width in px targeting >= 4 integer pixels per QR module. */
  minReadablePngPx: number;
  /** True in Studio mode when exportPx falls below 4 px/module (risk of blurry unreadable PNG). */
  pngTooSmall: boolean;
  /** Plain-English warning whenever transparentBg is active (dark-mode/dark-surface hazard). */
  transparentWarning: string | null;
  /** Unified honest verdict — never shows green ready when ISO is D/F, decode fails, or PNG is too small. */
  effectiveVerdict: EffectiveVerdict;
  /** Real-world centimeter print size benchmarks for the current QR density & logo. */
  printRuler: PrintRulerPreset[];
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
  const safeExportPx = clampExportPx(style.exportPx);
  /* Real decode test: render the exact export to a canvas and scan it back,
     confirming the payload round-trips. In Studio mode, cap decode resolution
     at safeExportPx so unreadable small PNGs (e.g. 128px dense UTM links) are
     caught honestly instead of falsely passing at 385px. */
  useEffect(() => {
    if (!effectiveMatrix) return;
    const id = ++decodeReq.current;
    const epoch = liveEpoch;
    const targetPx = proMode
      ? liveDecodePx(effectiveMatrix.size, style.margin)
      : Math.min(liveDecodePx(effectiveMatrix.size, style.margin), safeExportPx);
    const t = window.setTimeout(async () => {
      const result = await verifyQRCanvasDecode(
        effectiveMatrix,
        toExportRenderOptions(style, logoGrid, logoN),
        payload,
        {
          px: targetPx,
          fallbackBg: decodeFallbackBg,
          allowInvert: false,
        },
      );
      if (decodeReq.current !== id) return;
      setDecodeRes({ epoch, ...result });
    }, 450);
    return () => window.clearTimeout(t);
  }, [effectiveMatrix, style, logoGrid, logoN, payload, decodeFallbackBg, liveEpoch, proMode, safeExportPx]);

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

  const totalModules = effectiveMatrix ? effectiveMatrix.size + 2 * exportMargin(style.margin) : 0;
  const fullBleedUnfadedLogo = Boolean(
    style.logo && style.logoMode === "stitch" && style.logoScale >= 0.85 && style.logoFade <= 0.15,
  );
  const minSafePrintCm = effectiveMatrix
    ? Math.max(2.0, Number((((totalModules * 0.4) / 10) + (fullBleedUnfadedLogo ? 0.5 : 0)).toFixed(1)))
    : 2.0;
  const minReadablePngPx = effectiveMatrix ? totalModules * 4 : 128;
  const pngTooSmall = Boolean(effectiveMatrix && !proMode && safeExportPx < minReadablePngPx);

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
            ? `See-through background — strong on ${sub.label.toLowerCase()} (${ratio.toFixed(1)}:1), but disappears on dark surfaces`
            : `Too faint on ${sub.label.toLowerCase()} (${ratio.toFixed(1)}:1) — use darker ink or turn off Transparent paper`
          : ratio >= 4.5
            ? `The code stands out clearly from the background (${ratio.toFixed(1)}:1)`
            : `Too faint (${ratio.toFixed(1)}:1) — make the code darker or the background lighter`,
        pass: ratio >= 4.5,
      },
      {
        label: "Right way round",
        detail: polarity
          ? "Dark code on a light background — easy for cameras"
          : "Light code on dark — most phone cameras fail to scan this",
        pass: polarity,
      },
      {
        /* Synced to active export target (pdfWidthMm in Print Pro, 300-DPI width in Studio) */
        label: "Print size",
        detail: (() => {
          const xDimMm = targetWidthMm / totalModules;
          const widthLabel = proMode ? `${Math.round(targetWidthMm)} mm` : `${(targetWidthMm / 10).toFixed(1)} cm`;
          return xDimMm >= 0.4 && targetWidthMm / 10 >= minSafePrintCm
            ? `At ${widthLabel} wide, each square prints ${xDimMm.toFixed(2)} mm — safe to print from ${minSafePrintCm.toFixed(1)} cm+`
            : `Needs at least ${minSafePrintCm.toFixed(1)} cm wide to scan reliably (at ${widthLabel}, squares are only ${xDimMm.toFixed(2)} mm)`;
        })(),
        pass: targetWidthMm / totalModules >= 0.4 && targetWidthMm / 10 >= minSafePrintCm,
      },
    ];
    if (pngTooSmall) {
      list.push({
        label: "PNG picture size",
        detail: `${safeExportPx} px is too small for this busy code (${(safeExportPx / totalModules).toFixed(1)} dots/square) — raise PNG size to at least ${Math.ceil(minReadablePngPx / 64) * 64} px`,
        pass: false,
      });
    }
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
        detail: fullBleedUnfadedLogo
          ? "Full-size logo with very low fade can fail on small 2 cm prints — add 20–30% Fade or print larger"
          : logoSafety.message,
        pass: logoSafety.pass && !fullBleedUnfadedLogo,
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
          ? `Clean and simple — safe from ${minSafePrintCm.toFixed(1)} cm wide`
          : effectiveMatrix.version <= 20
            ? `Busy link (${effectiveMatrix.size}×${effectiveMatrix.size} squares) — print at least ${minSafePrintCm.toFixed(1)} cm wide or shorten your link`
            : `Very busy (${effectiveMatrix.size}×${effectiveMatrix.size} squares) — print at least ${minSafePrintCm.toFixed(1)} cm wide and test first`,
      pass: effectiveMatrix.version <= 20,
    });
    return list;
  }, [
    effectiveMatrix,
    style,
    payload,
    logoN,
    inlaySafety,
    inlayClamped,
    effectiveBg,
    sub.label,
    targetWidthMm,
    proMode,
    totalModules,
    minSafePrintCm,
    minReadablePngPx,
    pngTooSmall,
    safeExportPx,
    fullBleedUnfadedLogo,
  ]);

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

  const isoFailed = isoGrade !== null && (isoGrade.letter === "D" || isoGrade.letter === "F");
  const passed = checks.filter((c) => c.pass).length;
  /* fold the real decode test into the headline pass count */
  const totalChecks = checks.length + (decode ? 1 : 0);
  const totalPassed = passed + (decode?.status === "pass" ? 1 : 0);
  const verified =
    effectiveMatrix !== null &&
    totalChecks > 0 &&
    totalPassed === totalChecks &&
    !isoFailed &&
    !pngTooSmall;
  const verifying =
    effectiveMatrix !== null &&
    passed === checks.length &&
    !isoFailed &&
    !pngTooSmall &&
    decode?.status === "testing";

  const transparentWarning = style.transparentBg
    ? "See-through background disappears on dark shirts, dark slides, and dark chat apps — add a white box if unsure."
    : null;

  const effectiveVerdict: EffectiveVerdict = (() => {
    if (!effectiveMatrix) return "risk";
    if (
      decode?.status === "fail" ||
      isoFailed ||
      pngTooSmall ||
      style.margin < 4 ||
      subContrast < 4.5 ||
      luminance(style.fg) >= luminance(effectiveBg)
    ) {
      return "risk";
    }
    if (verifying) return "verifying";
    if (passed < checks.length || decode?.status === "error") return "caution";
    return "ready";
  })();

  const printRuler = useMemo<PrintRulerPreset[]>(() => {
    const presets: Array<{ id: PrintRulerPreset["id"]; label: string; widthCm: number }> = [
      { id: "card", label: "Card", widthCm: 2.5 },
      { id: "hangtag", label: "Hangtag", widthCm: 3.5 },
      { id: "poster", label: "Poster", widthCm: 8.0 },
    ];
    return presets.map((p) => {
      const status: PrintRulerPreset["status"] =
        effectiveVerdict === "risk"
          ? "risk"
          : p.widthCm >= minSafePrintCm
            ? "ok"
            : p.widthCm >= minSafePrintCm * 0.8
              ? "warn"
              : "risk";
      return { ...p, widthMm: Math.round(p.widthCm * 10), status };
    });
  }, [effectiveVerdict, minSafePrintCm]);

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
    minSafePrintCm,
    minReadablePngPx,
    pngTooSmall,
    transparentWarning,
    effectiveVerdict,
    printRuler,
  };
}
