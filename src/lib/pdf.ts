/**
 * Pure-TypeScript, zero-dependency vector PDF 1.4 writer for print-shop exports.
 *
 * Emits crisp vector geometry matching `renderSVG` / `renderCanvas`:
 * - Exact physical dimensions in millimetres (1 mm = 72 / 25.4 pt)
 * - Optional bleed (default 3 mm) + 8 hairline registration crop marks
 * - Merged module runs, Bézier circles/rounded corners, even-odd hollow finder
 *   rings (`f*`), Stitch/Inlay layers, ISO/IEC 15415:2024 dot-gain inset, and
 *   optional CTA frame with WinAnsi-sanitized Helvetica-Bold captions.
 */
import {
  buildDrawPlan,
  computeFrameLayout,
  hexToRgb,
  SVG_HALFTONE_OVERLAP,
  type DrawCommand,
  type QRMatrix,
  type QRRenderOptions,
} from "./qr";

export interface PDFExportOptions {
  /** Target physical trim width in millimetres (clamped to 20–300 mm). */
  widthMm: number;
  /** Draw registration crop marks & bleed around the trim box. */
  cropMarks: boolean;
  /** Bleed margin in millimetres when `cropMarks` is enabled (default 3 mm). */
  bleedMm?: number;
}

const MM_TO_PT = 72 / 25.4;
const BEZIER_K = 0.55228475;

const p = (n: number) => (Math.round(n * 1000) / 1000).toString();

function rgbOps(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  return `${p(r / 255)} ${p(g / 255)} ${p(b / 255)}`;
}

function isWinAnsiPrintable(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff);
}

function stripUnsupportedPdfChars(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (isWinAnsiPrintable(ch)) out += ch;
  }
  return out;
}

/**
 * Sanitizes text for PDF 1.4 Type 1 `/WinAnsiEncoding` strings and escapes
 * PDF string delimiters `(`, `)`, and `\`. Characters outside Latin-1
 * printable range (`0x20–0x7E`, `0xA0–0xFF`) are dropped cleanly and flagged.
 */
export function sanitizePdfText(raw: string): {
  text: string;
  charCount: number;
  hadUnsupportedChars: boolean;
} {
  let out = "";
  let charCount = 0;
  let hadUnsupportedChars = false;
  for (const ch of raw) {
    if (!isWinAnsiPrintable(ch)) {
      hadUnsupportedChars = true;
      continue;
    }
    charCount++;
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else out += ch;
  }
  return { text: out, charCount, hadUnsupportedChars };
}

function pdfRect(x: number, yTop: number, w: number, h: number, originX: number, trimTop: number, s: number): string {
  const px = originX + x * s;
  const py = trimTop - (yTop + h) * s;
  return `${p(px)} ${p(py)} ${p(w * s)} ${p(h * s)} re\n`;
}

function pdfRoundedRectPath(
  x: number,
  yTop: number,
  w: number,
  h: number,
  r: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) return pdfRect(x, yTop, w, h, originX, trimTop, s);
  const x0 = originX + x * s;
  const x1 = originX + (x + w) * s;
  const y1 = trimTop - yTop * s; // top in PDF Y-up coordinates
  const y0 = trimTop - (yTop + h) * s; // bottom in PDF Y-up coordinates
  const rr = rad * s;
  const c = rr * BEZIER_K;
  return (
    `${p(x0 + rr)} ${p(y1)} m\n` +
    `${p(x1 - rr)} ${p(y1)} l\n` +
    `${p(x1 - rr + c)} ${p(y1)} ${p(x1)} ${p(y1 - rr + c)} ${p(x1)} ${p(y1 - rr)} c\n` +
    `${p(x1)} ${p(y0 + rr)} l\n` +
    `${p(x1)} ${p(y0 + rr - c)} ${p(x1 - rr + c)} ${p(y0)} ${p(x1 - rr)} ${p(y0)} c\n` +
    `${p(x0 + rr)} ${p(y0)} l\n` +
    `${p(x0 + rr - c)} ${p(y0)} ${p(x0)} ${p(y0 + rr - c)} ${p(x0)} ${p(y0 + rr)} c\n` +
    `${p(x0)} ${p(y1 - rr)} l\n` +
    `${p(x0)} ${p(y1 - rr + c)} ${p(x0 + rr - c)} ${p(y1)} ${p(x0 + rr)} ${p(y1)} c\n` +
    `h\n`
  );
}

function pdfCirclePath(
  cx: number,
  cyTop: number,
  r: number,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const x = originX + cx * s;
  const y = trimTop - cyTop * s;
  const rr = r * s;
  const c = rr * BEZIER_K;
  return (
    `${p(x + rr)} ${p(y)} m\n` +
    `${p(x + rr)} ${p(y + c)} ${p(x + c)} ${p(y + rr)} ${p(x)} ${p(y + rr)} c\n` +
    `${p(x - c)} ${p(y + rr)} ${p(x - rr)} ${p(y + c)} ${p(x - rr)} ${p(y)} c\n` +
    `${p(x - rr)} ${p(y - c)} ${p(x - c)} ${p(y - rr)} ${p(x)} ${p(y - rr)} c\n` +
    `${p(x + c)} ${p(y - rr)} ${p(x + rr)} ${p(y - c)} ${p(x + rr)} ${p(y)} c\n` +
    `h\n`
  );
}

function pdfCommandPath(
  cmd: Exclude<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  if (cmd.kind === "circle") {
    return pdfCirclePath(cmd.cx, cmd.cy, cmd.r, originX, trimTop, s);
  }
  if (cmd.kind === "roundRect") {
    return pdfRoundedRectPath(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx, originX, trimTop, s);
  }
  const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
  return pdfRect(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap, originX, trimTop, s);
}

function pdfFinderPath(
  cmd: Extract<DrawCommand, { kind: "evenOddFinder" }>,
  originX: number,
  trimTop: number,
  s: number,
): string {
  const g = cmd.gain / 2;
  return (
    pdfRoundedRectPath(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter, originX, trimTop, s) +
    pdfRoundedRectPath(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner, originX, trimTop, s) +
    pdfRoundedRectPath(cmd.x + 2 + g, cmd.y + 2 + g, 3 - cmd.gain, 3 - cmd.gain, cmd.rCore, originX, trimTop, s)
  );
}

/** Encode a Latin-1 string to raw single-byte `Uint8Array`. */
function toLatin1Bytes(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

export function renderPDF(
  m: QRMatrix,
  o: QRRenderOptions,
  pdfOpts: PDFExportOptions,
): Uint8Array {
  const widthMm = Math.max(20, Math.min(300, Number.isFinite(pdfOpts.widthMm) ? pdfOpts.widthMm : 50));
  const plan = buildDrawPlan(m, o);
  const { layout } = plan;
  const trimW = widthMm * MM_TO_PT;
  const trimH = trimW * (layout.totalH / layout.totalW);
  const s = trimW / layout.totalW; // pt per module

  const bleedPt = pdfOpts.cropMarks ? Math.max(0, pdfOpts.bleedMm ?? 3) * MM_TO_PT : 0;
  const markPadPt = pdfOpts.cropMarks ? 6 * MM_TO_PT : 0;
  const outerPad = bleedPt + markPadPt;

  const pageW = trimW + outerPad * 2;
  const pageH = trimH + outerPad * 2;
  const originX = outerPad;
  const trimBottom = outerPad;
  const trimTop = outerPad + trimH;

  let stream = "";
  let batchFill: string | null = null;
  let batchRule: "f" | "f*" | null = null;
  let batchOps: string[] = [];

  const flushBatch = () => {
    if (batchOps.length > 0 && batchFill !== null && batchRule !== null) {
      stream += `${rgbOps(batchFill)} rg\n${batchOps.join("")}${batchRule}\n`;
      batchOps = [];
      batchFill = null;
      batchRule = null;
    }
  };

  /* 1. QR draw plan (background with optional bleed, modules, finders, logo) */
  for (const cmd of plan.commands) {
    if (cmd.kind === "rect" && cmd.seam === "background") {
      flushBatch();
      stream += `${rgbOps(cmd.fill)} rg\n`;
      stream += `${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(trimW + bleedPt * 2)} ${p(trimH + bleedPt * 2)} re f\n`;
      continue;
    }
    const rule: "f" | "f*" = cmd.kind === "evenOddFinder" ? "f*" : "f";
    if (batchFill !== cmd.fill || batchRule !== rule) {
      flushBatch();
      batchFill = cmd.fill;
      batchRule = rule;
    }
    batchOps.push(
      cmd.kind === "evenOddFinder"
        ? pdfFinderPath(cmd, originX, trimTop, s)
        : pdfCommandPath(cmd, originX, trimTop, s),
    );
  }
  flushBatch();

  /* 2. Optional CTA frame & WinAnsi Helvetica-Bold caption */
  const frame = computeFrameLayout(o, layout, stripUnsupportedPdfChars);
  if (frame) {
    const { text: caption, charCount } = sanitizePdfText(frame.caption);

    stream += `${rgbOps(frame.fill)} rg\n`;
    if (frame.style === "box") {
      stream +=
        pdfRoundedRectPath(
          frame.outer.x,
          frame.outer.y,
          frame.outer.w,
          frame.outer.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ) +
        pdfRect(frame.cutout.x, frame.cutout.y, frame.cutout.w, frame.cutout.h, originX, trimTop, s) +
        `f*\n`;
    } else {
      stream +=
        pdfRoundedRectPath(
          frame.bar.x,
          frame.bar.y,
          frame.bar.w,
          frame.bar.h,
          frame.cornerRadius,
          originX,
          trimTop,
          s,
        ) + `f\n`;
    }

    const visibleLen = Math.max(1, charCount);
    const fontPt = Math.max(1, frame.fontModules * s);
    // Approximate centered X using Helvetica-Bold average character width (~0.62 em)
    const estWidth = visibleLen * fontPt * frame.charWidthRatio;
    const textX = originX + Math.max(2, (trimW - estWidth) / 2);
    const barCenterY = trimTop - (frame.bar.y + frame.bar.h * 0.5) * s;
    const textY = barCenterY - fontPt * 0.34;
    stream += `BT\n${rgbOps(frame.ink)} rg\n/F1 ${p(fontPt)} Tf\n${p(textX)} ${p(textY)} Td\n(${caption}) Tj\nET\n`;
  }

  /* 6. Registration crop marks (8 hairline strokes strictly outside bleed) */
  if (pdfOpts.cropMarks) {
    const gap = bleedPt + 1.5 * MM_TO_PT;
    const len = 4 * MM_TO_PT;
    const xL = originX;
    const xR = originX + trimW;
    const yB = trimBottom;
    const yT = trimTop;
    stream += `0 0 0 RG 0.25 w\n`;
    // Top-left
    stream += `${p(xL - gap - len)} ${p(yT)} m ${p(xL - gap)} ${p(yT)} l S\n`;
    stream += `${p(xL)} ${p(yT + gap)} m ${p(xL)} ${p(yT + gap + len)} l S\n`;
    // Top-right
    stream += `${p(xR + gap)} ${p(yT)} m ${p(xR + gap + len)} ${p(yT)} l S\n`;
    stream += `${p(xR)} ${p(yT + gap)} m ${p(xR)} ${p(yT + gap + len)} l S\n`;
    // Bottom-left
    stream += `${p(xL - gap - len)} ${p(yB)} m ${p(xL - gap)} ${p(yB)} l S\n`;
    stream += `${p(xL)} ${p(yB - gap - len)} m ${p(xL)} ${p(yB - gap)} l S\n`;
    // Bottom-right
    stream += `${p(xR + gap)} ${p(yB)} m ${p(xR + gap + len)} ${p(yB)} l S\n`;
    stream += `${p(xR)} ${p(yB - gap - len)} m ${p(xR)} ${p(yB - gap)} l S\n`;
  }

  /* Assemble valid PDF 1.4 with exact byte offsets */
  const objects: string[] = [
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
    `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p(pageW)} ${p(pageH)}] ` +
      `/TrimBox [${p(originX)} ${p(trimBottom)} ${p(originX + trimW)} ${p(trimTop)}] ` +
      `/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
    `5 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return toLatin1Bytes(pdf);
}
