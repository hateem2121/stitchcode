/**
 * Worker-safe shared batch helpers and types used by both `src/lib/batch.ts`
 * and `src/lib/batchZip.worker.ts`. Keep this module free of DOM, Canvas,
 * React, and Web Worker imports.
 */
import type { BatchFormat } from "./capabilities";
import {
  buildGs1DigitalLink,
  hasDangerousUriScheme,
  sanitizeText,
  validateGs1Fields,
} from "./payloads";

export type VectorBatchFormat = "svg" | "pdf" | "eps";

export function isVectorBatchFormat(format: BatchFormat): format is VectorBatchFormat {
  return format === "svg" || format === "pdf" || format === "eps";
}

export const PROGRESS_THROTTLE_MS = 55;

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const REDUNDANT_EXPORT_EXT = /\.(svg|png|pdf|eps)$/i;

/** Strips path traversal, control characters, redundant export extensions, Windows reserved names, and unsafe symbols. */
export function sanitizeFilename(raw: string, fallbackIndex: number): string {
  const stripped = sanitizeText(raw).trim().replace(REDUNDANT_EXPORT_EXT, "");
  const clean = stripped
    .replace(/\.{2,}/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 64);
  if (!clean) return `qr-${String(fallbackIndex).padStart(3, "0")}`;
  return WINDOWS_RESERVED.test(clean) ? `qr-${clean}` : clean;
}

/** Escapes a CSV cell and neutralises spreadsheet formula prefixes (`= + - @`), including after leading whitespace or newlines. */
export function csvCell(value: string): string {
  const trimmedStart = value.trimStart();
  const hasLeadingFormula = /^[=+\-@\t\r]/.test(value) || /^[=+\-@]/.test(trimmedStart);
  const safe = hasLeadingFormula
    ? `'${trimmedStart.length < value.length && /^[=+\-@]/.test(trimmedStart) ? trimmedStart : value}`
    : value;
  if (/[",\r\n']/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export interface BatchMapping {
  mode: "raw" | "gs1";
  payloadCol: number;
  filenameCol: number | null;
  captionCol: number | null;
  gs1Domain?: string;
  gs1GtinCol?: number;
  gs1CpvCol?: number | null;
  gs1LotCol?: number | null;
  gs1SerialCol?: number | null;
  gs1ExpiryCol?: number | null;
}

export interface BatchRowResult {
  index: number;
  filename: string;
  payload: string;
  status: "ok" | "error";
  decoded?: "pass" | "fail" | "error" | "skipped";
  error?: string;
}

export interface BatchPreviewSnapshot {
  hasRows: boolean;
  rowIndex: number;
  totalRows: number;
  filename: string;
  payload: string;
  captionOverride: string;
  error: string | null;
}

export function isSameBatchPreview(
  a: BatchPreviewSnapshot,
  b: BatchPreviewSnapshot,
): boolean {
  return (
    a === b ||
    (a.hasRows === b.hasRows &&
      a.rowIndex === b.rowIndex &&
      a.totalRows === b.totalRows &&
      a.filename === b.filename &&
      a.payload === b.payload &&
      a.captionOverride === b.captionOverride &&
      a.error === b.error)
  );
}

export function resolveRowPayload(
  row: string[],
  mapping: BatchMapping,
): { ok: true; payload: string } | { ok: false; error: string } {
  if (mapping.mode === "gs1") {
    const gs1 = {
      domain: (mapping.gs1Domain ?? "").trim(),
      gtin: row[mapping.gs1GtinCol ?? mapping.payloadCol] ?? "",
      cpv:
        mapping.gs1CpvCol !== null && mapping.gs1CpvCol !== undefined
          ? (row[mapping.gs1CpvCol] ?? "")
          : "",
      lot:
        mapping.gs1LotCol !== null && mapping.gs1LotCol !== undefined
          ? (row[mapping.gs1LotCol] ?? "")
          : "",
      serial:
        mapping.gs1SerialCol !== null && mapping.gs1SerialCol !== undefined
          ? (row[mapping.gs1SerialCol] ?? "")
          : "",
      expiry:
        mapping.gs1ExpiryCol !== null && mapping.gs1ExpiryCol !== undefined
          ? (row[mapping.gs1ExpiryCol] ?? "")
          : "",
    };
    const firstError = Object.values(validateGs1Fields(gs1))[0];
    if (firstError) return { ok: false, error: firstError };
    return { ok: true, payload: buildGs1DigitalLink(gs1) };
  }

  const raw = sanitizeText(row[mapping.payloadCol] ?? "").trim();
  if (!raw) return { ok: false, error: "Empty payload cell" };
  if (hasDangerousUriScheme(raw)) {
    return { ok: false, error: "Unsafe link scheme blocked (javascript/vbscript/html data URI)" };
  }
  return { ok: true, payload: raw };
}

export function buildManifestCsv(results: BatchRowResult[]): string {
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
  return `\uFEFF${manifestLines.join("\r\n")}`;
}
