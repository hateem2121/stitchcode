/* ------------------------------------------------------------------ */
/* Pure-TypeScript RFC 4180 CSV parser, serializer, and sample builder */
/* ------------------------------------------------------------------ */

import type { QRType } from "./payloads";

/**
 * Parse RFC 4180 CSV text into a 2D array of string fields.
 * Handles:
 * - UTF-8 BOM (\uFEFF)
 * - Quoted fields containing commas, escaped quotes (""), and newlines
 * - CRLF (\r\n), LF (\n), and CR (\r) line endings
 * - Blank lines (skipped)
 */
export function parseCsv(raw: string): string[][] {
  if (!raw) return [];

  // Strip leading UTF-8 BOM if present
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  const pushRow = () => {
    row.push(field);
    field = "";
    // Skip completely blank lines (all fields empty/whitespace-only)
    const isBlank = row.every((cell) => cell.trim() === "");
    if (!isBlank) {
      rows.push(row);
    }
    row = [];
  };

  while (i < len) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          // Escaped quote ""
          field += '"';
          i += 2;
        } else {
          // Closing quote
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i += 1;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      i += 1;
    } else if (ch === "\r") {
      pushRow();
      i += i + 1 < len && text[i + 1] === "\n" ? 2 : 1;
    } else if (ch === "\n") {
      pushRow();
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }

  // Flush final row if there is any pending field or columns
  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  return rows;
}

const KNOWN_HEADER_TOKENS = new Set([
  "url",
  "link",
  "website",
  "href",
  "uri",
  "text",
  "message",
  "content",
  "body",
  "note",
  "label",
  "filename",
  "file",
  "file_name",
  "name",
  "title",
  "sku",
  "id",
  "code",
  "badge",
  "ssid",
  "network",
  "password",
  "pass",
  "encryption",
  "security",
  "hidden",
  "firstname",
  "first_name",
  "first",
  "lastname",
  "last_name",
  "last",
  "org",
  "organization",
  "organisation",
  "company",
  "job",
  "jobtitle",
  "job_title",
  "phone",
  "tel",
  "telephone",
  "number",
  "mobile",
  "email",
  "to",
  "recipient",
  "subject",
]);

function looksLikeHeaderCell(cell: string): boolean {
  const normalized = cell.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!normalized) return false;
  // URLs, emails, and phone numbers are data, not headers
  if (/^https?:\/\//i.test(normalized)) return false;
  if (normalized.includes("@") || normalized.includes(".com") || normalized.includes(".org")) {
    return false;
  }
  return KNOWN_HEADER_TOKENS.has(normalized);
}

export interface CsvHeaderDetection {
  headers: string[];
  dataRows: string[][];
  hasHeader: boolean;
}

/**
 * Inspect parsed CSV rows and determine whether row 0 is a header row.
 * Returns normalized column headers (or Column 1, Column 2, ... when no header).
 */
export function detectCsvHeader(rows: string[][]): CsvHeaderDetection {
  if (rows.length === 0) {
    return { headers: [], dataRows: [], hasHeader: false };
  }

  const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const first = rows[0];
  const hasHeader =
    rows.length >= 2 && first.some((cell) => looksLikeHeaderCell(cell));

  if (hasHeader) {
    const headers = Array.from({ length: colCount }, (_, idx) => {
      const h = (first[idx] ?? "").trim();
      return h || `Column ${idx + 1}`;
    });
    return { headers, dataRows: rows.slice(1), hasHeader: true };
  }

  const headers = Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
  return { headers, dataRows: rows, hasHeader: false };
}

/** Escape a single field per RFC 4180. */
export function escapeCsvField(value: string): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Serialize rows into an RFC 4180 CSV string with CRLF line endings. */
export function stringifyCsv(rows: string[][]): string {
  return rows.map((r) => r.map(escapeCsvField).join(",")).join("\r\n") + "\r\n";
}

/** Build a friendly sample CSV template for the selected QRType. */
export function buildSampleCsv(type: QRType): string {
  switch (type) {
    case "url":
      return stringifyCsv([
        ["url", "filename"],
        ["https://example.com/badges/ada", "badge-ada-lovelace"],
        ["https://example.com/badges/grace", "badge-grace-hopper"],
        ["https://example.com/badges/alan", "badge-alan-turing"],
      ]);
    case "text":
      return stringifyCsv([
        ["text", "filename"],
        ["Table 01 — Welcome to the studio!", "table-01"],
        ["Table 02 — Scan for the workshop guide", "table-02"],
        ["Table 03 — Wi-Fi details at the front desk", "table-03"],
      ]);
    case "wifi":
      return stringifyCsv([
        ["ssid", "password", "encryption", "filename"],
        ["Studio-Guest", "welcome2026", "WPA", "wifi-guest"],
        ["Workshop-Lab", "printsafe42", "WPA", "wifi-lab"],
      ]);
    case "vcard":
      return stringifyCsv([
        ["firstName", "lastName", "org", "title", "phone", "email", "website", "filename"],
        [
          "Ada",
          "Lovelace",
          "Analytical Engines",
          "Lead Inventor",
          "+44 20 7946 0001",
          "ada@engines.co",
          "https://engines.co/ada",
          "card-ada",
        ],
        [
          "Grace",
          "Hopper",
          "Compiler Works",
          "Chief Architect",
          "+1 202 555 0142",
          "grace@compiler.dev",
          "https://compiler.dev/grace",
          "card-grace",
        ],
      ]);
    case "email":
      return stringifyCsv([
        ["to", "subject", "body", "filename"],
        ["print@studio.co", "Badge order #101", "Please print 50 matte copies.", "email-order-101"],
        ["support@studio.co", "Packaging quote", "Requesting a kraft paper proof.", "email-quote"],
      ]);
    case "sms":
      return stringifyCsv([
        ["number", "message", "filename"],
        ["+44 7700 900123", "Check-in confirmed for Booth A1", "sms-booth-a1"],
        ["+44 7700 900456", "Check-in confirmed for Booth B2", "sms-booth-b2"],
      ]);
    case "phone":
      return stringifyCsv([
        ["phone", "filename"],
        ["+44 20 7946 0001", "phone-reception"],
        ["+44 20 7946 0002", "phone-print-desk"],
      ]);
  }
}
