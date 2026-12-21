/**
 * Worker-safe shared batch helpers and types used by both `src/lib/batch.ts`
 * and `src/lib/batchZip.worker.ts`. Keep this module free of DOM, Canvas,
 * React, and Web Worker imports.
 */
import type { BatchFormat } from "./capabilities";
import {
  buildGs1DigitalLink,
  sanitizeText,
  validateGs1Fields,
} from "./payloads";

export type VectorBatchFormat = "svg" | "pdf" | "eps";

export function isVectorBatchFormat(format: BatchFormat): format is VectorBatchFormat {
  return format === "svg" || format === "pdf" || format === "eps";
}

export const PROGRESS_THROTTLE_MS = 55;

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
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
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
  return manifestLines.join("\r\n");
}
