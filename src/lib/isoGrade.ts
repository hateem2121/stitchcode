/**
 * Offline ISO/IEC 15415:2024 quantitative 2D barcode print-quality estimator.
 *
 * Evaluates six core verification dimensions (Symbol Contrast, Modulation /
 * Substrate Noise, Fixed Pattern / Quiet Zone, Unused Error Correction,
 * X-Dimension / Print Growth, and Reflectance Polarity) and reports both the
 * ISO 4.0–0.0 numerical grade and letter grade (A–F).
 */
import { contrastRatio, luminance, type QRMatrix } from "./qr";
import type { InlaySafety } from "./qrSafety";
import { exportMargin, type StyleState } from "./style";

export type IsoLetter = "A" | "B" | "C" | "D" | "F";

export interface IsoMetric {
  code: "SC" | "MOD" | "FPD" | "UEC" | "XDIM" | "POL";
  label: string;
  grade: number; // 0..4
  letter: IsoLetter;
  value: string;
  note: string;
}

export interface Iso15415Report {
  letter: IsoLetter;
  score: number; // 0.0..4.0
  xDimMm: number;
  metrics: IsoMetric[];
}

export interface IsoGradeInput {
  matrix: QRMatrix;
  style: StyleState;
  substrateId: "white" | "kraft" | "knit" | "cotton" | "nylon";
  substrateColor: string;
  /** Active physical width in mm (e.g. pdfWidthMm in Press mode, or 300-DPI width in Web mode) */
  targetWidthMm: number;
  decodeStatus: "testing" | "pass" | "fail" | "error" | null;
  inlaySafety?: InlaySafety | null;
}

const SUBSTRATE_TEXTURE_PENALTY: Record<IsoGradeInput["substrateId"], number> = {
  white: 0,
  nylon: 0.04,
  cotton: 0.08,
  kraft: 0.1,
  knit: 0.14,
};

function toLetter(grade: number): IsoLetter {
  if (grade >= 3.5) return "A";
  if (grade >= 2.5) return "B";
  if (grade >= 1.5) return "C";
  if (grade >= 0.5) return "D";
  return "F";
}

function scoreThreshold(val: number, a: number, b: number, c: number, d: number): number {
  if (val >= a) return 4;
  if (val >= b) return 3;
  if (val >= c) return 2;
  if (val >= d) return 1;
  return 0;
}

export function computeIso15415Grade({
  matrix,
  style,
  substrateId,
  substrateColor,
  targetWidthMm,
  decodeStatus,
  inlaySafety,
}: IsoGradeInput): Iso15415Report {
  const effectiveBg = style.transparentBg ? substrateColor : style.bg;
  const lumFg = luminance(style.fg);
  const lumBg = luminance(effectiveBg);
  const rMax = Math.max(lumFg, lumBg);
  const rMin = Math.min(lumFg, lumBg);
  const scPct = Math.round((rMax - rMin) * 100);
  const ratio = contrastRatio(style.fg, effectiveBg);

  // 1. Symbol Contrast (SC): ISO 15415 grades >=70% A, >=55% B, >=40% C, >=20% D
  const scGrade = scoreThreshold(scPct, 70, 55, 40, 20);

  // 2. Modulation (MOD): effective contrast reduced by substrate fiber texture (when transparent) & logo stitch density
  const textureLoss = style.transparentBg ? SUBSTRATE_TEXTURE_PENALTY[substrateId] : 0;
  const logoLoss = style.logo ? (style.logoMode === "stitch" ? Math.max(0, 0.16 - style.logoFade * 0.22) : 0.06) : 0;
  const modPct = Math.max(0, Math.round(Math.max(0, rMax - rMin - textureLoss - logoLoss) * 100));
  const modGrade = scoreThreshold(modPct, 65, 50, 35, 20);

  // 3. Fixed Pattern Damage / Quiet Zone (FPD): requires >= 4 modules clear border
  const fpdGrade = style.margin >= 4 ? 4 : style.margin === 3 ? 2 : style.margin === 2 ? 1 : 0;

  // 4. Unused Error Correction (UEC): RS remaining budget
  let uecPct = 100;
  if (decodeStatus === "fail") {
    uecPct = 0;
  } else if (style.logo && style.logoMode === "inlay" && inlaySafety) {
    uecPct = Math.max(0, Math.round(100 - inlaySafety.worstBlockPct));
  } else if (style.logo && style.logoMode === "stitch") {
    uecPct = Math.round(80 + style.logoFade * 20);
  }
  const uecGrade =
    decodeStatus === "fail"
      ? 0
      : scoreThreshold(uecPct, 62, 50, 37, 25);

  // 5. X-Dimension & Print Growth compensation on porous textiles
  const totalModules = matrix.size + 2 * exportMargin(style.margin);
  const xDimMm = Math.max(0.05, targetWidthMm / totalModules);
  const porousFabric = style.transparentBg && (substrateId === "cotton" || substrateId === "knit");
  let xGrade = scoreThreshold(xDimMm, 0.4, 0.3, 0.25, 0.19);
  if (porousFabric && style.dotGain === 0 && xGrade > 1) {
    // Uncompensated ink spread on cotton/knit lowers print-growth margin by 1 grade step
    xGrade = Math.max(2, xGrade - 1);
  }

  // 6. Reflectance Polarity (POL): dark modules on light substrate
  const normalPolarity = lumFg < lumBg;
  const polGrade = normalPolarity ? 4 : 1;

  const metrics: IsoMetric[] = [
    {
      code: "SC",
      label: "Symbol Contrast",
      grade: scGrade,
      letter: toLetter(scGrade),
      value: `${scPct}% (${ratio.toFixed(1)}:1)`,
      note: scGrade >= 3 ? "Strong ink-to-substrate separation" : "Increase contrast between code and stock",
    },
    {
      code: "MOD",
      label: "Modulation",
      grade: modGrade,
      letter: toLetter(modGrade),
      value: `${modPct}%`,
      note: style.transparentBg
        ? `Includes ${substrateId} surface noise`
        : "Uniform opaque paper backing",
    },
    {
      code: "FPD",
      label: "Quiet Zone & Finders",
      grade: fpdGrade,
      letter: toLetter(fpdGrade),
      value: `${style.margin} mod`,
      note: style.margin >= 4 ? "ISO 18004 4-module floor met" : "Raise blank border to at least 4 squares",
    },
    {
      code: "UEC",
      label: "Error Margin (UEC)",
      grade: uecGrade,
      letter: toLetter(uecGrade),
      value: `${uecPct}% (EC ${style.ec})`,
      note:
        decodeStatus === "fail"
          ? "Live decode failed — apply Auto-Fix"
          : `${uecPct}% Reed-Solomon reserve available`,
    },
    {
      code: "XDIM",
      label: "X-Dim & Dot Gain",
      grade: xGrade,
      letter: toLetter(xGrade),
      value: `${xDimMm.toFixed(2)} mm`,
      note: porousFabric && style.dotGain === 0
        ? "Add 4–8% dot-gain inset for porous fabric"
        : `Module pitch at ${Math.round(targetWidthMm)} mm trim`,
    },
    {
      code: "POL",
      label: "Polarity",
      grade: polGrade,
      letter: toLetter(polGrade),
      value: normalPolarity ? "Dark on light" : "Inverted",
      note: normalPolarity ? "Standard camera polarity" : "Inverted codes fail on older phone scanners",
    },
  ];

  // ISO/IEC 15415 overall symbol grade is governed by the lowest parameter grade
  // (weighted slightly so a Grade B fabric dot-gain advisory still averages cleanly on score).
  const minGrade = metrics.reduce((acc, item) => Math.min(acc, item.grade), 4);
  const avgGrade = metrics.reduce((acc, item) => acc + item.grade, 0) / metrics.length;
  const score =
    decodeStatus === "fail"
      ? 0
      : Math.round((minGrade * 0.75 + avgGrade * 0.25) * 10) / 10;
  const letter = decodeStatus === "fail" ? "F" : toLetter(minGrade);

  return {
    letter,
    score,
    xDimMm,
    metrics,
  };
}
