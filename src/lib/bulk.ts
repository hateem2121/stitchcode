/* ------------------------------------------------------------------ */
/* Bulk batch data model, column mapping, sanitization, and ZIP export */
/* ------------------------------------------------------------------ */

import { strToU8, zipSync, type Zippable } from "fflate";
import {
  DEFAULT_FORMS,
  buildPayload,
  summarize,
  validate,
  type FormState,
  type QRType,
} from "./payloads";
import {
  canvasToBlob,
  createMatrix,
  logoRegionModules,
  logoToGrid,
  renderCanvas,
  renderSVG,
  type ECLevel,
  type QRMatrix,
} from "./qr";
import { maxSafeInlayN } from "./qrSafety";
import { toRenderOptions, type StyleState } from "./style";
import { stringifyCsv } from "./csv";

/** Soft cap to protect browser memory during high-res PNG generation. */
export const BULK_MAX_ROWS = 250;

/** Items rendered per main-thread slice before yielding to the event loop. */
export const BULK_CHUNK_SIZE = 5;

export type BulkInputSource = "paste" | "csv";
export type BulkExportFormat = "png" | "svg";

export type BulkFieldKey =
  | "primary"
  | "filename"
  | "password"
  | "encryption"
  | "hidden"
  | "lastName"
  | "org"
  | "title"
  | "phone"
  | "email"
  | "website"
  | "subject"
  | "body"
  | "message";

export type BulkColumnMap = Partial<Record<BulkFieldKey, number | null>>;

export interface BulkFieldSpec {
  key: BulkFieldKey;
  label: string;
  required?: boolean;
  aliases: string[];
}

export interface BulkRowRaw {
  id: string;
  /** 1-indexed row number from the user's input */
  rowNumber: number;
  forms: FormState;
  /** Optional custom filename / label (without extension) */
  label: string;
  /** User-toggled exclusion from export */
  skipped: boolean;
}

export interface BulkRowValidated extends BulkRowRaw {
  payload: string;
  errors: string[];
  valid: boolean;
}

export interface BulkParseResult {
  rows: BulkRowRaw[];
  totalCount: number;
  truncatedCount: number;
}

export interface BulkExportProgress {
  completed: number;
  total: number;
  phase: "rendering" | "packaging";
}

export interface BulkExportResult {
  blob: Blob;
  exportedCount: number;
  skippedCount: number;
  errorCount: number;
  zipFilename: string;
}

/* ------------------------- column specs --------------------------- */

const FILENAME_SPEC: BulkFieldSpec = {
  key: "filename",
  label: "Filename / Label (optional)",
  aliases: ["filename", "file_name", "file", "label", "name", "title", "sku", "id", "badge", "code"],
};

export function getColumnSpecsForType(type: QRType): BulkFieldSpec[] {
  switch (type) {
    case "url":
      return [
        {
          key: "primary",
          label: "URL column",
          required: true,
          aliases: ["url", "link", "website", "href", "uri", "destination"],
        },
        FILENAME_SPEC,
      ];
    case "text":
      return [
        {
          key: "primary",
          label: "Text column",
          required: true,
          aliases: ["text", "message", "content", "body", "note", "value"],
        },
        FILENAME_SPEC,
      ];
    case "phone":
      return [
        {
          key: "primary",
          label: "Phone column",
          required: true,
          aliases: ["phone", "tel", "telephone", "number", "mobile"],
        },
        FILENAME_SPEC,
      ];
    case "wifi":
      return [
        {
          key: "primary",
          label: "Network name (SSID)",
          required: true,
          aliases: ["ssid", "network", "wifi", "name"],
        },
        {
          key: "password",
          label: "Password",
          aliases: ["password", "pass", "key", "secret"],
        },
        {
          key: "encryption",
          label: "Security (WPA/WEP/nopass)",
          aliases: ["encryption", "security", "type", "auth"],
        },
        {
          key: "hidden",
          label: "Hidden (true/false)",
          aliases: ["hidden"],
        },
        FILENAME_SPEC,
      ];
    case "vcard":
      return [
        {
          key: "primary",
          label: "First name",
          required: true,
          aliases: ["firstname", "first_name", "first", "givenname", "given_name", "name"],
        },
        {
          key: "lastName",
          label: "Last name",
          aliases: ["lastname", "last_name", "last", "surname", "familyname", "family_name"],
        },
        {
          key: "org",
          label: "Organisation",
          aliases: ["org", "organization", "organisation", "company"],
        },
        {
          key: "title",
          label: "Job title",
          aliases: ["title", "jobtitle", "job_title", "role"],
        },
        {
          key: "phone",
          label: "Phone",
          aliases: ["phone", "tel", "mobile", "cell"],
        },
        {
          key: "email",
          label: "Email",
          aliases: ["email", "mail"],
        },
        {
          key: "website",
          label: "Website",
          aliases: ["website", "url", "web", "site"],
        },
        FILENAME_SPEC,
      ];
    case "email":
      return [
        {
          key: "primary",
          label: "Recipient (To)",
          required: true,
          aliases: ["to", "email", "recipient", "address"],
        },
        {
          key: "subject",
          label: "Subject",
          aliases: ["subject", "title"],
        },
        {
          key: "body",
          label: "Body",
          aliases: ["body", "message", "text", "content"],
        },
        FILENAME_SPEC,
      ];
    case "sms":
      return [
        {
          key: "primary",
          label: "Phone number",
          required: true,
          aliases: ["number", "phone", "tel", "to", "mobile"],
        },
        {
          key: "message",
          label: "Message",
          aliases: ["message", "body", "text", "sms"],
        },
        FILENAME_SPEC,
      ];
  }
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/** Auto-map CSV column headers to the active QRType's fields. */
export function autoMapColumns(headers: string[], type: QRType): BulkColumnMap {
  const specs = getColumnSpecsForType(type);
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const map: BulkColumnMap = {};

  for (const spec of specs) {
    let matched: number | null = null;
    for (const alias of spec.aliases) {
      const idx = normalized.findIndex((h, i) => !used.has(i) && h === alias);
      if (idx !== -1) {
        matched = idx;
        break;
      }
    }
    if (matched !== null) {
      map[spec.key] = matched;
      used.add(matched);
    } else {
      map[spec.key] = null;
    }
  }

  // Always default primary to column 0 if no header matched and at least one column exists
  if (map.primary == null && headers.length > 0) {
    map.primary = 0;
    used.add(0);
  }

  // For single-primary types with 2+ columns, if filename wasn't matched by name,
  // pick the next unused column when there are exactly 2 columns (e.g. "url, label" without header)
  if (
    (type === "url" || type === "text" || type === "phone") &&
    map.filename == null &&
    headers.length === 2
  ) {
    const second = [0, 1].find((i) => !used.has(i));
    if (second !== undefined) {
      map.filename = second;
    }
  }

  return map;
}

/* ------------------------- row builders --------------------------- */

function cloneDefaultForms(): FormState {
  return {
    ...DEFAULT_FORMS,
    url: "",
    text: "",
    phone: "",
    wifi: { ...DEFAULT_FORMS.wifi },
    vcard: { ...DEFAULT_FORMS.vcard },
    email: { ...DEFAULT_FORMS.email },
    sms: { ...DEFAULT_FORMS.sms },
  };
}

function parseWifiEncryption(raw: string): "WPA" | "WEP" | "nopass" {
  const v = raw.trim().toUpperCase();
  if (v === "WEP") return "WEP";
  if (v === "NOPASS" || v === "OPEN" || v === "NONE") return "nopass";
  return "WPA";
}

function parseBool(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes";
}

function cell(row: string[], idx: number | null | undefined): string {
  if (idx == null || idx < 0 || idx >= row.length) return "";
  return row[idx] ?? "";
}

export function buildFormFromPrimary(type: QRType, value: string): FormState {
  const f = cloneDefaultForms();
  switch (type) {
    case "url":
      f.url = value.trim();
      break;
    case "text":
      f.text = value;
      break;
    case "phone":
      f.phone = value.trim();
      break;
    case "wifi":
      f.wifi.ssid = value.trim();
      break;
    case "vcard":
      f.vcard.firstName = value.trim();
      break;
    case "email":
      f.email.to = value.trim();
      break;
    case "sms":
      f.sms.number = value.trim();
      break;
  }
  return f;
}

export function getRowPrimaryValue(type: QRType, forms: FormState): string {
  switch (type) {
    case "url":
      return forms.url;
    case "text":
      return forms.text;
    case "phone":
      return forms.phone;
    case "wifi":
      return forms.wifi.ssid;
    case "vcard":
      return [forms.vcard.firstName, forms.vcard.lastName].filter(Boolean).join(" ");
    case "email":
      return forms.email.to;
    case "sms":
      return forms.sms.number;
  }
}

export function updateRowPrimaryValue(type: QRType, forms: FormState, value: string): FormState {
  switch (type) {
    case "url":
      return { ...forms, url: value };
    case "text":
      return { ...forms, text: value };
    case "phone":
      return { ...forms, phone: value };
    case "wifi":
      return { ...forms, wifi: { ...forms.wifi, ssid: value } };
    case "vcard": {
      const parts = value.trim().split(/\s+/);
      const firstName = parts[0] ?? "";
      const lastName = parts.slice(1).join(" ");
      return { ...forms, vcard: { ...forms.vcard, firstName, lastName } };
    }
    case "email":
      return { ...forms, email: { ...forms.email, to: value } };
    case "sms":
      return { ...forms, sms: { ...forms.sms, number: value } };
  }
}

/** Build bulk rows from a multiline pasted list (one item per line). */
export function rowsFromPastedList(
  text: string,
  type: QRType,
  maxRows: number = BULK_MAX_ROWS,
): BulkParseResult {
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((line) => (type === "text" ? line : line.trim()))
    .filter((line) => line.trim().length > 0);

  const totalCount = lines.length;
  const capped = lines.slice(0, maxRows);
  const rows: BulkRowRaw[] = capped.map((line, i) => ({
    id: `row-${i + 1}`,
    rowNumber: i + 1,
    forms: buildFormFromPrimary(type, line),
    label: "",
    skipped: false,
  }));

  return {
    rows,
    totalCount,
    truncatedCount: Math.max(0, totalCount - capped.length),
  };
}

/** Build bulk rows from parsed CSV data rows using the chosen column map. */
export function rowsFromCsv(
  dataRows: string[][],
  type: QRType,
  colMap: BulkColumnMap,
  maxRows: number = BULK_MAX_ROWS,
): BulkParseResult {
  const totalCount = dataRows.length;
  const capped = dataRows.slice(0, maxRows);

  const rows: BulkRowRaw[] = capped.map((rawRow, i) => {
    const f = cloneDefaultForms();
    const primary = cell(rawRow, colMap.primary);
    switch (type) {
      case "url":
        f.url = primary.trim();
        break;
      case "text":
        f.text = primary;
        break;
      case "phone":
        f.phone = primary.trim();
        break;
      case "wifi":
        f.wifi.ssid = primary.trim();
        f.wifi.password = cell(rawRow, colMap.password);
        f.wifi.encryption = parseWifiEncryption(cell(rawRow, colMap.encryption));
        f.wifi.hidden = parseBool(cell(rawRow, colMap.hidden));
        break;
      case "vcard":
        f.vcard.firstName = primary.trim();
        f.vcard.lastName = cell(rawRow, colMap.lastName).trim();
        f.vcard.org = cell(rawRow, colMap.org).trim();
        f.vcard.title = cell(rawRow, colMap.title).trim();
        f.vcard.phone = cell(rawRow, colMap.phone).trim();
        f.vcard.email = cell(rawRow, colMap.email).trim();
        f.vcard.website = cell(rawRow, colMap.website).trim();
        break;
      case "email":
        f.email.to = primary.trim();
        f.email.subject = cell(rawRow, colMap.subject).trim();
        f.email.body = cell(rawRow, colMap.body);
        break;
      case "sms":
        f.sms.number = primary.trim();
        f.sms.message = cell(rawRow, colMap.message);
        break;
    }

    return {
      id: `row-${i + 1}`,
      rowNumber: i + 1,
      forms: f,
      label: cell(rawRow, colMap.filename).trim(),
      skipped: false,
    };
  });

  return {
    rows,
    totalCount,
    truncatedCount: Math.max(0, totalCount - capped.length),
  };
}

/** Validate all bulk rows against the active EC level using buildPayload + validate. */
export function validateBulkRows(
  rows: BulkRowRaw[],
  type: QRType,
  ec: ECLevel,
): BulkRowValidated[] {
  return rows.map((row) => {
    const payload = buildPayload(type, row.forms);
    const errors = validate(type, row.forms, ec);
    const valid = errors.length === 0 && payload.length > 0;
    return {
      ...row,
      payload,
      errors,
      valid,
    };
  });
}

/* ------------------------- filename safety ------------------------ */

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Sanitize a user-provided label/filename into a safe, flat archive filename
 * stem (no extension). Prevents path traversal (`..`, `/`, `\`), control
 * characters, Windows reserved names, and excessive length.
 */
export function sanitizeFilename(raw: string, fallback: string): string {
  // Strip any extension if user included .png or .svg
  let s = raw.trim().replace(/\.(png|svg)$/i, "");
  // Remove path traversal markers and directory separators
  s = s.replace(/\.\./g, "-").replace(/[/\\]/g, "-");
  // Strip control characters and OS-forbidden filename characters
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001F\u007F<>:"|?*]/g, "");
  // Keep letters, digits, hyphens, underscores, spaces, dots; replace others with hyphen
  s = s.replace(/[^a-zA-Z0-9._\-\s]/g, "-");
  // Collapse whitespace and repeated separators
  s = s.replace(/[\s]+/g, "-").replace(/-{2,}/g, "-");
  // Strip leading/trailing dots and hyphens
  s = s.replace(/^[.-]+|[.-]+$/g, "");
  // Limit length
  s = s.slice(0, 64).replace(/[.-]+$/, "");

  if (!s) return fallback;
  if (WINDOWS_RESERVED.test(s)) return `qr-${s}`;
  return s;
}

/**
 * Allocate a unique filename (case-insensitive) with extension, appending
 * `-2`, `-3`, ... on collision. Also avoids colliding with `manifest.csv`.
 */
export function allocateUniqueFilename(
  base: string,
  ext: BulkExportFormat,
  usedLower: Set<string>,
): string {
  const safeBase = base.toLowerCase() === "manifest" ? "qr-manifest" : base;
  let candidate = `${safeBase}.${ext}`;
  let suffix = 2;
  while (usedLower.has(candidate.toLowerCase())) {
    candidate = `${safeBase}-${suffix}.${ext}`;
    suffix += 1;
  }
  usedLower.add(candidate.toLowerCase());
  return candidate;
}

/* ------------------------- chunked ZIP export --------------------- */

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

function createAbortError(): DOMException {
  return new DOMException("Batch export cancelled", "AbortError");
}

export interface ExportBulkZipOptions {
  rows: BulkRowValidated[];
  type: QRType;
  style: StyleState;
  format: BulkExportFormat;
  signal?: AbortSignal;
  chunkSize?: number;
  onProgress?: (progress: BulkExportProgress) => void;
  /** Optional dependency injection overrides for deterministic unit testing */
  deps?: {
    logoToGrid?: typeof logoToGrid;
    renderCanvas?: typeof renderCanvas;
    canvasToBlob?: typeof canvasToBlob;
    renderSVG?: typeof renderSVG;
    yieldSlice?: () => Promise<void>;
  };
}

/**
 * Render all valid non-skipped rows in chunked main-thread slices and package
 * them with `manifest.csv` into a client-side `.zip` archive via `fflate`.
 *
 * - Enforces ISO 18004 4-module quiet zone floor (`margin: Math.max(4, style.margin)`).
 * - Caches rasterized `logoToGrid` buffers by `matrix.size` so identical QR
 *   versions do not re-rasterize the logo.
 * - Yields between slices so the browser stays responsive and cancellation via
 *   `AbortSignal` takes effect promptly.
 */
export async function exportBulkZip(options: ExportBulkZipOptions): Promise<BulkExportResult> {
  const {
    rows,
    type,
    style,
    format,
    signal,
    chunkSize = BULK_CHUNK_SIZE,
    onProgress,
    deps,
  } = options;

  const runLogoToGrid = deps?.logoToGrid ?? logoToGrid;
  const runRenderCanvas = deps?.renderCanvas ?? renderCanvas;
  const runCanvasToBlob = deps?.canvasToBlob ?? canvasToBlob;
  const runRenderSVG = deps?.renderSVG ?? renderSVG;
  const runYield = deps?.yieldSlice ?? yieldToMain;

  const validExportable = rows.filter((r) => r.valid && !r.skipped);
  const totalToRender = validExportable.length;

  const files: Zippable = {};
  const usedFilenames = new Set<string>(["manifest.csv"]);
  const manifestRows: string[][] = [["row", "filename", "payload", "status"]];

  // Cache rasterized logo buffers by matrix.size for this export run
  const logoCache = new Map<number, { grid: Uint8Array; n: number }>();

  const getCachedLogo = async (
    matrix: QRMatrix,
  ): Promise<{ grid: Uint8Array | null; n: number }> => {
    if (!style.logo) return { grid: null, n: 0 };
    if (!style.logo.startsWith("data:") && !style.logo.startsWith("http")) {
      return { grid: null, n: 0 };
    }
    const cached = logoCache.get(matrix.size);
    if (cached) return cached;

    const n =
      style.logoMode === "inlay"
        ? logoRegionModules(matrix.size, style.logoScale, maxSafeInlayN(matrix, style.ec))
        : logoRegionModules(matrix.size, style.logoScale);
    const res = style.logoMode === "stitch" ? 3 : 1;

    const grid = await runLogoToGrid(
      style.logo,
      n,
      style.logoThreshold,
      style.bg,
      style.logoEdge,
      {
        res,
        brightness: style.logoBrightness,
        contrast: style.logoContrast,
        fade: style.logoFade,
      },
    );
    const entry = { grid, n };
    logoCache.set(matrix.size, entry);
    return entry;
  };

  let renderedCount = 0;
  let exportedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  onProgress?.({ completed: 0, total: totalToRender, phase: "rendering" });

  for (let i = 0; i < rows.length; i++) {
    if (signal?.aborted) throw createAbortError();

    const row = rows[i];

    if (row.skipped) {
      skippedCount += 1;
      manifestRows.push([String(row.rowNumber), "", row.payload, "skipped"]);
      continue;
    }

    if (!row.valid) {
      errorCount += 1;
      const reason = row.errors.join("; ") || "Invalid payload";
      manifestRows.push([String(row.rowNumber), "", row.payload, `error: ${reason}`]);
      continue;
    }

    const padNum = String(row.rowNumber).padStart(3, "0");
    const fallbackStem = `qr-${padNum}`;
    const rawStem = row.label || summarize(type, row.forms);
    const stem = sanitizeFilename(rawStem, fallbackStem);
    const filename = allocateUniqueFilename(stem, format, usedFilenames);

    try {
      const matrix = createMatrix(row.payload, style.ec);
      const { grid, n } = await getCachedLogo(matrix);
      if (signal?.aborted) throw createAbortError();

      // Enforce ISO 18004 4-module quiet zone floor on every exported bulk code
      const opts = {
        ...toRenderOptions(style, grid, n, style.bg),
        margin: Math.max(4, style.margin),
      };

      if (format === "svg") {
        const svg = runRenderSVG(matrix, opts, style.exportPx);
        files[filename] = strToU8(svg);
      } else {
        const canvas = await runRenderCanvas(matrix, opts, style.exportPx);
        if (signal?.aborted) throw createAbortError();
        const blob = await runCanvasToBlob(canvas);
        if (signal?.aborted) throw createAbortError();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        // PNG is already zlib-compressed — store at level 0 for fast, low-memory packaging
        files[filename] = [bytes, { level: 0 }];
      }

      exportedCount += 1;
      manifestRows.push([String(row.rowNumber), filename, row.payload, "exported"]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
      errorCount += 1;
      const msg = err instanceof Error ? err.message : "Render failed";
      manifestRows.push([String(row.rowNumber), "", row.payload, `error: ${msg}`]);
    }

    renderedCount += 1;
    onProgress?.({ completed: renderedCount, total: totalToRender, phase: "rendering" });

    // Yield to the main thread every chunkSize rendered items
    if (renderedCount % chunkSize === 0 && renderedCount < totalToRender) {
      await runYield();
      if (signal?.aborted) throw createAbortError();
    }
  }

  if (signal?.aborted) throw createAbortError();

  onProgress?.({ completed: totalToRender, total: totalToRender, phase: "packaging" });
  await runYield();
  if (signal?.aborted) throw createAbortError();

  files["manifest.csv"] = strToU8(stringifyCsv(manifestRows));
  const zipped = zipSync(files);
  // Copy into a fresh ArrayBuffer so Blob constructor has a clean ArrayBufferView
  const zipBytes = new Uint8Array(zipped.byteLength);
  zipBytes.set(zipped);
  const blob = new Blob([zipBytes], { type: "application/zip" });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const zipFilename = `stitchcode-bulk-${type}-${format}-${dateStamp}.zip`;

  return {
    blob,
    exportedCount,
    skippedCount,
    errorCount,
    zipFilename,
  };
}
