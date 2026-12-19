/**
 * Offline Batch CSV/TSV → ZIP QR generator for Print Pro (hangtags, care
 * labels, serialized SKUs, event badges). Runs 100% locally in the browser
 * using `fflate` for DEFLATE ZIP packaging.
 */
import { strToU8, zipSync, type Zippable } from "fflate";
import {
  canvasToBlob,
  createMatrix,
  renderCanvas,
  renderSVG,
  type QRMatrix,
} from "./qr";
import { renderPDF } from "./pdf";
import { buildGs1DigitalLink, normalizeGtin14, sanitizeText } from "./payloads";
import {
  rasterizeLogoGrid,
  resolveLogoRegion,
  toExportRenderOptions,
  verifyQRCanvasDecode,
  type StyleState,
} from "./style";

export const BATCH_MAX_ROWS = 500;

interface ParsedTable {
  headers: string[];
  rows: string[][];
  delimiter: "," | "\t";
  totalRowCount: number;
  truncated: boolean;
}

/** RFC 4180 CSV/TSV parser with automatic delimiter detection, quoted commas,
 *  escaped double quotes, and CRLF/LF handling. */
export function parseBatchTable(input: string, hasHeader = true): ParsedTable {
  const cleaned = input.replace(/^\uFEFF/, "").trim();
  if (!cleaned) return { headers: [], rows: [], delimiter: ",", totalRowCount: 0, truncated: false };

  const firstLineEnd = cleaned.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? cleaned : cleaned.slice(0, firstLineEnd);
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  const delimiter: "," | "\t" = tabs > commas ? "\t" : ",";

  const allRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) allRows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) allRows.push(row);

  if (allRows.length === 0) {
    return { headers: [], rows: [], delimiter, totalRowCount: 0, truncated: false };
  }

  const colCount = allRows.reduce((m, r) => Math.max(m, r.length), 0);
  const normalizeRow = (r: string[]) =>
    Array.from({ length: colCount }, (_, i) => r[i] ?? "");

  if (hasHeader) {
    const headers = normalizeRow(allRows[0]).map((h, i) => h || `Column ${i + 1}`);
    const dataRows = allRows.slice(1);
    const rows = dataRows.slice(0, BATCH_MAX_ROWS).map(normalizeRow);
    return {
      headers,
      rows,
      delimiter,
      totalRowCount: dataRows.length,
      truncated: dataRows.length > BATCH_MAX_ROWS,
    };
  }

  const headers = Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  const rows = allRows.slice(0, BATCH_MAX_ROWS).map(normalizeRow);
  return {
    headers,
    rows,
    delimiter,
    totalRowCount: allRows.length,
    truncated: allRows.length > BATCH_MAX_ROWS,
  };
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Strips path traversal, control characters, Windows reserved names, and unsafe symbols. */
export function sanitizeFilename(raw: string, fallbackIndex: number): string {
  const clean = sanitizeText(raw)
    .replace(/\.{2,}/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 64);
  if (!clean) return `qr-${String(fallbackIndex).padStart(3, "0")}`;
  return WINDOWS_RESERVED.test(clean) ? `qr-${clean}` : clean;
}

/** Escapes a CSV cell and neutralises spreadsheet formula prefixes (`= + - @`). */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n']/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export type BatchFormat = "svg" | "png" | "pdf" | "svg+png";

export interface BatchMapping {
  mode: "raw" | "gs1";
  payloadCol: number;
  filenameCol: number | null;
  captionCol: number | null;
  gs1Domain?: string;
  gs1GtinCol?: number;
  gs1LotCol?: number | null;
  gs1SerialCol?: number | null;
}

export interface BatchRowResult {
  index: number;
  filename: string;
  payload: string;
  status: "ok" | "error";
  decoded?: "pass" | "fail" | "error" | "skipped";
  error?: string;
}

export interface BatchSample {
  rowIndex: number;
  filename: string;
  payload: string;
  caption: string;
}

/**
 * Applies a per-row CSV caption override to a StyleState. When a non-empty
 * caption is provided and the user has not explicitly chosen a frame style
 * (`"none"`), auto-enables the `"bottom"` frame so the caption renders in
 * SVG, Canvas, and PDF outputs. Blank captions leave `style` unchanged.
 */
export function applyBatchCaptionStyle(style: StyleState, caption: string): StyleState {
  const trimmed = caption.trim();
  if (!trimmed) return style;
  return {
    ...style,
    frameStyle: style.frameStyle === "none" ? "bottom" : style.frameStyle,
    frameText: trimmed,
  };
}

/**
 * Resolves row 1 of a parsed batch table for live preview. Returns `null` when
 * the table has no rows or row 1 fails payload validation.
 */
export function resolveBatchSample(rows: string[][], mapping: BatchMapping): BatchSample | null {
  if (rows.length === 0) return null;
  const row = rows[0];
  const resolved = resolveRowPayload(row, mapping);
  if (!resolved.ok) return null;
  const rawName =
    mapping.filenameCol !== null && mapping.filenameCol !== undefined
      ? (row[mapping.filenameCol] ?? "")
      : "";
  const filename = sanitizeFilename(rawName, 1);
  const caption =
    mapping.captionCol !== null && mapping.captionCol !== undefined
      ? (row[mapping.captionCol] ?? "").trim()
      : "";
  return {
    rowIndex: 1,
    filename,
    payload: resolved.payload,
    caption,
  };
}

interface BatchRunOptions {
  format: BatchFormat;
  verifyDecode: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

function resolveRowPayload(row: string[], mapping: BatchMapping): { ok: true; payload: string } | { ok: false; error: string } {
  if (mapping.mode === "gs1") {
    const domain = (mapping.gs1Domain ?? "").trim();
    if (!domain) return { ok: false, error: "GS1 resolver domain is required" };
    const rawGtin = row[mapping.gs1GtinCol ?? mapping.payloadCol] ?? "";
    const gtin = normalizeGtin14(rawGtin);
    if (!gtin.ok) return { ok: false, error: gtin.reason };
    const lot = mapping.gs1LotCol !== null && mapping.gs1LotCol !== undefined ? (row[mapping.gs1LotCol] ?? "") : "";
    const serial = mapping.gs1SerialCol !== null && mapping.gs1SerialCol !== undefined ? (row[mapping.gs1SerialCol] ?? "") : "";
    const uri = buildGs1DigitalLink({
      domain,
      gtin: gtin.gtin14,
      cpv: "",
      lot,
      serial,
      expiry: "",
    });
    if (!uri) return { ok: false, error: "Invalid GS1 resolver domain" };
    return { ok: true, payload: uri };
  }

  const raw = sanitizeText(row[mapping.payloadCol] ?? "").trim();
  if (!raw) return { ok: false, error: "Empty payload cell" };
  return { ok: true, payload: raw };
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function generateBatchZip(
  rows: string[][],
  mapping: BatchMapping,
  style: StyleState,
  opts: BatchRunOptions,
): Promise<{ zip: Uint8Array; results: BatchRowResult[] }> {
  const capped = rows.slice(0, BATCH_MAX_ROWS);
  const total = capped.length;
  const results: BatchRowResult[] = [];
  const files: Zippable = {};
  const usedLower = new Set<string>();

  /* Cache rasterised logo grids by matrix size so multi-hundred-row batches
     at the same QR version only rasterise the logo once. */
  const logoCache = new Map<string, { grid: Uint8Array; n: number }>();

  async function getCachedLogo(matrix: QRMatrix): Promise<{ grid: Uint8Array | null; n: number }> {
    if (!style.logo) return { grid: null, n: 0 };
    const { n } = resolveLogoRegion(matrix, style.logoMode, style.logoScale, style.ec);
    const key = `${matrix.size}:${n}:${style.logoMode}`;
    const hit = logoCache.get(key);
    if (hit) return hit;
    const grid = await rasterizeLogoGrid(style.logo, n, {
      mode: style.logoMode,
      threshold: style.logoThreshold,
      bg: style.bg,
      transparentBg: style.transparentBg,
      edge: style.logoEdge,
      brightness: style.logoBrightness,
      contrast: style.logoContrast,
      fade: style.logoFade,
    });
    const entry = { grid, n };
    logoCache.set(key, entry);
    return entry;
  }

  for (let i = 0; i < total; i++) {
    if (opts.signal?.aborted) break;
    const row = capped[i];
    const rowIndex = i + 1;

    const rawName =
      mapping.filenameCol !== null && mapping.filenameCol !== undefined
        ? (row[mapping.filenameCol] ?? "")
        : "";
    const baseName = sanitizeFilename(rawName, rowIndex);
    let filename = baseName;
    let suffix = 2;
    while (usedLower.has(filename.toLowerCase())) {
      filename = `${baseName}-${suffix}`;
      suffix++;
    }
    usedLower.add(filename.toLowerCase());

    const resolved = resolveRowPayload(row, mapping);
    if (!resolved.ok) {
      const errorCol =
        mapping.mode === "gs1" ? (mapping.gs1GtinCol ?? mapping.payloadCol) : mapping.payloadCol;
      results.push({
        index: rowIndex,
        filename,
        payload: row[errorCol] ?? "",
        status: "error",
        decoded: "skipped",
        error: resolved.error,
      });
      opts.onProgress?.(rowIndex, total);
      await yieldTick();
      continue;
    }

    const payload = resolved.payload;
    let matrix: QRMatrix;
    try {
      matrix = createMatrix(payload, style.ec);
    } catch {
      results.push({
        index: rowIndex,
        filename,
        payload,
        status: "error",
        decoded: "skipped",
        error: `Payload exceeds level ${style.ec} QR capacity`,
      });
      opts.onProgress?.(rowIndex, total);
      await yieldTick();
      continue;
    }

    const captionOverride =
      mapping.captionCol !== null && mapping.captionCol !== undefined
        ? (row[mapping.captionCol] ?? "").trim()
        : "";
    const rowStyle = applyBatchCaptionStyle(style, captionOverride);

    try {
      const { grid, n } = await getCachedLogo(matrix);
      const exportOpts = toExportRenderOptions(rowStyle, grid, n);

      let decodedStatus: "pass" | "fail" | "error" | "skipped" = "skipped";
      if (opts.verifyDecode) {
        const check = await verifyQRCanvasDecode(matrix, exportOpts, payload, {
          px: 512,
          fallbackBg: "#ffffff",
        });
        decodedStatus = check.status;
      }

      if (opts.format === "svg" || opts.format === "svg+png") {
        const svg = renderSVG(matrix, exportOpts, rowStyle.exportPx);
        files[`${filename}.svg`] = [strToU8(svg), { level: 6 }];
      }
      if (opts.format === "png" || opts.format === "svg+png") {
        const canvas = await renderCanvas(matrix, exportOpts, rowStyle.exportPx);
        const blob = await canvasToBlob(canvas);
        const buf = new Uint8Array(await blob.arrayBuffer());
        // PNG is already zlib-compressed — level 0 avoids wasted CPU
        files[`${filename}.png`] = [buf, { level: 0 }];
      }
      if (opts.format === "pdf") {
        const pdfBytes = renderPDF(matrix, exportOpts, {
          widthMm: rowStyle.pdfWidthMm,
          cropMarks: rowStyle.pdfCropMarks,
        });
        files[`${filename}.pdf`] = [pdfBytes, { level: 6 }];
      }

      results.push({
        index: rowIndex,
        filename,
        payload,
        status: "ok",
        decoded: decodedStatus,
      });
    } catch (err) {
      results.push({
        index: rowIndex,
        filename,
        payload,
        status: "error",
        decoded: "skipped",
        error: err instanceof Error ? err.message : "Failed to render QR code",
      });
    }

    opts.onProgress?.(rowIndex, total);
    await yieldTick();
  }

  const manifestLines = [
    "row,filename,status,decoded,payload,error",
    ...results.map((r) =>
      [
        String(r.index),
        csvCell(r.filename),
        r.status,
        r.decoded ?? "skipped",
        csvCell(r.payload),
        csvCell(r.error ?? ""),
      ].join(","),
    ),
  ];
  files["manifest.csv"] = [strToU8(manifestLines.join("\r\n")), { level: 6 }];

  const zip = zipSync(files);
  return { zip, results };
}
