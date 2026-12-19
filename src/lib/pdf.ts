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
  alignmentCenters,
  buildMergedRuns,
  clampDotGain,
  frameCaptionInk,
  hexToRgb,
  inFinderRegion,
  isFunctional,
  layoutMetrics,
  subtractRect,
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
    const cp = ch.codePointAt(0) ?? 0;
    const supported = (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff);
    if (!supported) {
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

function hasActiveLogo(m: QRMatrix, o: QRRenderOptions): boolean {
  if (!o.logoGrid || o.logoN < 3 || o.logoN > m.size) return false;
  if (o.logoMode === "stitch") {
    const res = Math.max(1, Math.round(o.logoRes));
    const N = o.logoN * res;
    return o.logoGrid.length === N * N;
  }
  return o.logoGrid.length === o.logoN * o.logoN;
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
  const layout = layoutMetrics(m.size, o.margin, o.frameStyle ?? "none");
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

  const ox0 = layout.qrOffsetX;
  const oy0 = layout.qrOffsetY;
  const gain = clampDotGain(o.dotGain);
  const g = gain / 2;
  const transparent = o.bg === "transparent";
  const centers = alignmentCenters(m.version);
  const logoActive = hasActiveLogo(m, o);
  const logoOx = logoActive ? Math.floor((m.size - o.logoN) / 2) : -1;
  const inLogoData = (x: number, y: number) =>
    logoActive &&
    x >= logoOx &&
    x < logoOx + o.logoN &&
    y >= logoOx &&
    y < logoOx + o.logoN &&
    !isFunctional(x, y, m.size, centers);

  let stream = "";

  /* 1. Background fill (extended into bleed when cropMarks is enabled) */
  if (!transparent) {
    stream += `${rgbOps(o.bg)} rg\n`;
    stream += `${p(originX - bleedPt)} ${p(trimBottom - bleedPt)} ${p(trimW + bleedPt * 2)} ${p(trimH + bleedPt * 2)} re f\n`;
  }

  /* 2. Base QR modules */
  let fgPath = "";
  if (o.dotStyle === "square") {
    if (gain === 0) {
      for (const run of buildMergedRuns(
        m.size,
        m.size,
        (x, y) => m.get(x, y) && !inFinderRegion(x, y, m.size) && !inLogoData(x, y),
      )) {
        fgPath += pdfRect(ox0 + run.x, oy0 + run.y, run.w, 1, originX, trimTop, s);
      }
    } else {
      const sz = 1 - gain;
      for (let y = 0; y < m.size; y++) {
        for (let x = 0; x < m.size; x++) {
          if (!m.get(x, y) || inFinderRegion(x, y, m.size) || inLogoData(x, y)) continue;
          fgPath += pdfRect(ox0 + x + g, oy0 + y + g, sz, sz, originX, trimTop, s);
        }
      }
    }
  } else {
    for (let y = 0; y < m.size; y++) {
      for (let x = 0; x < m.size; x++) {
        if (!m.get(x, y) || inFinderRegion(x, y, m.size)) continue;
        if (isFunctional(x, y, m.size, centers)) {
          fgPath += pdfRect(ox0 + x + g, oy0 + y + g, 1 - gain, 1 - gain, originX, trimTop, s);
        } else if (!inLogoData(x, y)) {
          if (o.dotStyle === "dots") {
            fgPath += pdfCirclePath(ox0 + x + 0.5, oy0 + y + 0.5, Math.max(0.28, 0.44 - g), originX, trimTop, s);
          } else {
            const w = Math.max(0.65, 0.88 - gain);
            const off = (1 - w) / 2;
            fgPath += pdfRoundedRectPath(ox0 + x + off, oy0 + y + off, w, w, 0.3, originX, trimTop, s);
          }
        }
      }
    }
  }
  if (fgPath) {
    stream += `${rgbOps(o.fg)} rg\n${fgPath}f\n`;
  }

  /* 3. Three hollow even-odd finder rings (`f*`) */
  const roundedCorners = o.cornerStyle === "rounded";
  const ro = roundedCorners ? 2.3 : 0;
  const ri = roundedCorners ? 1.5 : 0;
  const rc = roundedCorners ? 1.05 : 0;
  let findersPath = "";
  for (const [fx, fy] of [
    [ox0, oy0],
    [ox0 + m.size - 7, oy0],
    [ox0, oy0 + m.size - 7],
  ] as const) {
    findersPath += pdfRoundedRectPath(fx + g, fy + g, 7 - gain, 7 - gain, ro, originX, trimTop, s);
    findersPath += pdfRoundedRectPath(fx + 1 - g, fy + 1 - g, 5 + gain, 5 + gain, ri, originX, trimTop, s);
    findersPath += pdfRoundedRectPath(fx + 2 + g, fy + 2 + g, 3 - gain, 3 - gain, rc, originX, trimTop, s);
  }
  stream += `${rgbOps(o.fg)} rg\n${findersPath}f*\n`;

  /* 4. Stitch / Inlay logo pass */
  if (logoActive) {
    const grid = o.logoGrid!;
    if (o.logoMode === "stitch") {
      const n = o.logoN;
      const res = Math.max(1, Math.round(o.logoRes));
      const N = n * res;
      const ox = Math.floor((m.size - n) / 2);
      const u = 1 / res;
      const pad = 0.02;
      let htBg = "";
      let htFg = "";

      if (!transparent) {
        for (const run of buildMergedRuns(N, N, (i, j) => {
          const mx = ox + Math.floor(i / res);
          const my = ox + Math.floor(j / res);
          return !isFunctional(mx, my, m.size, centers) && grid[j * N + i] === 0;
        })) {
          htBg += pdfRect(ox0 + ox + run.x * u, oy0 + ox + run.y * u, run.w * u + pad, u + pad, originX, trimTop, s);
        }
        for (const run of buildMergedRuns(N, N, (i, j) => {
          const mx = ox + Math.floor(i / res);
          const my = ox + Math.floor(j / res);
          return !isFunctional(mx, my, m.size, centers) && grid[j * N + i] === 1;
        })) {
          htFg += pdfRect(ox0 + ox + run.x * u, oy0 + ox + run.y * u, run.w * u + pad, u + pad, originX, trimTop, s);
        }
      } else {
        for (let j = 0; j < N; j++) {
          const my = ox + Math.floor(j / res);
          for (let i = 0; i < N; i++) {
            if (grid[j * N + i] !== 1) continue;
            const mx = ox + Math.floor(i / res);
            if (isFunctional(mx, my, m.size, centers)) continue;
            const rx = ox0 + ox + i * u;
            const ry = oy0 + ox + j * u;
            const rw = u + pad;
            if (!m.get(mx, my)) {
              for (const [px_, py_, pw, ph] of subtractRect(rx, ry, rw, rw, ox0 + mx + 0.19, oy0 + my + 0.19, 0.62, 0.62)) {
                htFg += pdfRect(px_, py_, pw, ph, originX, trimTop, s);
              }
            } else {
              htFg += pdfRect(rx, ry, rw, rw, originX, trimTop, s);
            }
          }
        }
      }

      if (htBg) stream += `${rgbOps(o.bg)} rg\n${htBg}f\n`;
      if (htFg) stream += `${rgbOps(o.fg)} rg\n${htFg}f\n`;

      let latBg = "";
      let latFg = "";
      const dotSquare = Math.max(0.4, 0.62 - gain);
      const dotOffset = (1 - dotSquare) / 2;
      for (let y = ox; y < ox + n; y++) {
        for (let x = ox; x < ox + n; x++) {
          if (inFinderRegion(x, y, m.size)) continue;
          const X = ox0 + x;
          const Y = oy0 + y;
          const dark = m.get(x, y);
          if (isFunctional(x, y, m.size, centers)) {
            if (dark) latFg += pdfRect(X + g, Y + g, 1 - gain, 1 - gain, originX, trimTop, s);
            else if (!transparent) latBg += pdfRect(X, Y, 1, 1, originX, trimTop, s);
          } else {
            if (!dark && transparent) continue;
            let seg: string;
            if (o.dotStyle === "dots") {
              seg = pdfCirclePath(X + 0.5, Y + 0.5, Math.max(0.18, 0.27 - (dark ? g : 0)), originX, trimTop, s);
            } else if (o.dotStyle === "rounded") {
              const w = Math.max(0.4, 0.58 - (dark ? gain : 0));
              const off = (1 - w) / 2;
              seg = pdfRoundedRectPath(X + off, Y + off, w, w, 0.17, originX, trimTop, s);
            } else if (dark) {
              seg = pdfRect(X + dotOffset, Y + dotOffset, dotSquare, dotSquare, originX, trimTop, s);
            } else {
              seg = pdfRect(X + 0.19, Y + 0.19, 0.62, 0.62, originX, trimTop, s);
            }
            if (dark) latFg += seg;
            else latBg += seg;
          }
        }
      }
      if (latBg) stream += `${rgbOps(o.bg)} rg\n${latBg}f\n`;
      if (latFg) stream += `${rgbOps(o.fg)} rg\n${latFg}f\n`;
    } else {
      const region = o.logoN;
      const ox = Math.floor((m.size - region) / 2);
      let inBg = "";
      let inFg = "";
      if (!transparent) {
        for (const run of buildMergedRuns(region, region, (i, j) => {
          const x = ox + i;
          const y = ox + j;
          return !isFunctional(x, y, m.size, centers) && grid[j * region + i] === 0;
        })) {
          inBg += pdfRect(ox0 + ox + run.x, oy0 + ox + run.y, run.w, 1, originX, trimTop, s);
        }
      }
      if (gain === 0) {
        for (const run of buildMergedRuns(region, region, (i, j) => {
          const x = ox + i;
          const y = ox + j;
          return !isFunctional(x, y, m.size, centers) && grid[j * region + i] === 1;
        })) {
          inFg += pdfRect(ox0 + ox + run.x, oy0 + ox + run.y, run.w, 1, originX, trimTop, s);
        }
      } else {
        const sz = 1 - gain;
        for (let j = 0; j < region; j++) {
          for (let i = 0; i < region; i++) {
            const x = ox + i;
            const y = ox + j;
            if (isFunctional(x, y, m.size, centers)) continue;
            if (grid[j * region + i] === 1) inFg += pdfRect(ox0 + x + g, oy0 + y + g, sz, sz, originX, trimTop, s);
          }
        }
      }
      if (inBg) stream += `${rgbOps(o.bg)} rg\n${inBg}f\n`;
      if (inFg) stream += `${rgbOps(o.fg)} rg\n${inFg}f\n`;
    }
  }

  /* 5. Optional CTA frame & WinAnsi Helvetica-Bold caption */
  const frameStyle = o.frameStyle ?? "none";
  if (frameStyle !== "none") {
    const rawCaption = (o.frameText ?? "SCAN ME").trim().slice(0, 32) || "SCAN ME";
    // Strip unsupported chars first, then trim so whitespace-only results fall back cleanly
    const strippedVisible = Array.from(rawCaption)
      .filter((ch) => {
        const cp = ch.codePointAt(0) ?? 0;
        return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff);
      })
      .join("")
      .trim();
    const finalVisible = strippedVisible || "SCAN ME";
    const { text: caption, charCount } = sanitizePdfText(finalVisible);
    const r = Math.min(1.4, layout.barH * 0.25);

    stream += `${rgbOps(o.fg)} rg\n`;
    if (frameStyle === "box") {
      stream +=
        pdfRoundedRectPath(0, 0, layout.totalW, layout.totalH, r, originX, trimTop, s) +
        pdfRect(layout.pad, layout.pad, layout.qrTotal, layout.qrTotal, originX, trimTop, s) +
        `f*\n`;
    } else {
      stream += pdfRoundedRectPath(0, layout.barY, layout.totalW, layout.barH, r, originX, trimTop, s) + `f\n`;
    }

    const ink = frameCaptionInk(o.fg, o.bg);
    const visibleLen = Math.max(1, charCount);
    const maxFontPt = layout.barH * 0.52 * s;
    const fitFontPt = (trimW * 0.84) / (visibleLen * 0.62);
    const fontPt = Math.max(1, Math.min(maxFontPt, fitFontPt));
    // Approximate centered X using Helvetica-Bold average character width (~0.62 em)
    const estWidth = visibleLen * fontPt * 0.62;
    const textX = originX + Math.max(2, (trimW - estWidth) / 2);
    const barCenterY = trimTop - (layout.barY + layout.barH * 0.5) * s;
    const textY = barCenterY - fontPt * 0.34;
    stream += `BT\n${rgbOps(ink)} rg\n/F1 ${p(fontPt)} Tf\n${p(textX)} ${p(textY)} Td\n(${caption}) Tj\nET\n`;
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
