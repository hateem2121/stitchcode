/**
 * Offline Batch CSV/TSV → ZIP QR generator for Print Pro (hangtags, care
 * labels, serialized SKUs, event badges). Runs 100% locally in the browser
 * using `fflate` for DEFLATE ZIP packaging.
 */
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from "fflate";
import type { BatchZipWorkerRequest, BatchZipWorkerResponse } from "./batchZip.worker";
import {
  canvasToBlob,
  createMatrix,
  renderCanvas,
  renderSVG,
  type ECLevel,
  type QRMatrix,
} from "./qr";
import { renderPDF } from "./pdf";
import { renderEPS } from "./eps";
import {
  buildGs1DigitalLink,
  buildPayload,
  DEFAULT_FORMS,
  sanitizeText,
  validateFields,
  validateGs1Fields,
  type FormState,
} from "./payloads";
import {
  clampExportPx,
  rasterizeLogoGrid,
  resolveLogoRegion,
  toExportRenderOptions,
  verifyQRCanvasDecode,
  type StyleState,
} from "./style";

import {
  BATCH_MAX_ROWS,
  BATCH_FORMATS,
  type BatchFormat,
} from "./capabilities";

export { BATCH_MAX_ROWS, BATCH_FORMATS, type BatchFormat };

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

export type BatchMode = "raw" | "gs1" | "vcard" | "wifi";
export type WifiEncryption = "WPA" | "WEP" | "nopass";

export interface BatchMapping {
  mode: BatchMode;
  payloadCol: number;
  filenameCol: number | null;
  captionCol: number | null;
  gs1Domain?: string;
  gs1GtinCol?: number;
  gs1CpvCol?: number | null;
  gs1LotCol?: number | null;
  gs1SerialCol?: number | null;
  gs1ExpiryCol?: number | null;
  vcardFirstNameCol?: number | null;
  vcardLastNameCol?: number | null;
  vcardOrgCol?: number | null;
  vcardTitleCol?: number | null;
  vcardPhoneCol?: number | null;
  vcardEmailCol?: number | null;
  vcardWebsiteCol?: number | null;
  wifiSsidCol?: number | null;
  wifiPasswordCol?: number | null;
  wifiEncryptionCol?: number | null;
  wifiHiddenCol?: number | null;
  wifiDefaultEncryption?: WifiEncryption;
}

export interface BatchRowResult {
  index: number;
  filename: string;
  payload: string;
  status: "ok" | "error";
  decoded?: "pass" | "fail" | "error" | "skipped";
  error?: string;
}

interface BatchRunOptions {
  format: BatchFormat;
  verifyDecode: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Normalizes a Wi-Fi encryption cell (`wpa`, `wpa2`, `wep`, `nopass`, `none`, `open`)
 *  with safe fallback when blank or unrecognized. */
export function normalizeWifiEncryption(
  raw: string | undefined,
  fallback: WifiEncryption = "WPA",
): WifiEncryption {
  const clean = sanitizeText(raw ?? "").trim().toLowerCase();
  if (!clean) return fallback;
  if (
    clean === "wpa" ||
    clean === "wpa2" ||
    clean === "wpa3" ||
    clean === "wpa/wpa2" ||
    clean === "wpa2/wpa3"
  ) {
    return "WPA";
  }
  if (clean === "wep") return "WEP";
  if (clean === "nopass" || clean === "none" || clean === "open" || clean === "unsecured") {
    return "nopass";
  }
  return fallback;
}

/** Normalizes a Wi-Fi hidden-SSID boolean cell (`true`, `1`, `yes`). */
export function normalizeWifiHidden(raw: string | undefined): boolean {
  const clean = sanitizeText(raw ?? "").trim().toLowerCase();
  return clean === "true" || clean === "1" || clean === "yes" || clean === "y" || clean === "hidden";
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function findHeaderIndex(
  normalizedHeaders: string[],
  aliases: readonly string[],
  exclude?: ReadonlySet<number>,
): number | null {
  for (const alias of aliases) {
    const idx = normalizedHeaders.findIndex((h, i) => h === alias && !exclude?.has(i));
    if (idx !== -1) return idx;
  }
  return null;
}

const CAPTION_ALIASES = ["caption", "frame_text", "frame", "label", "cta", "tagline", "footer"] as const;
const FILENAME_ALIASES = ["filename", "file_name", "file", "slug", "sku", "id", "code"] as const;
const RAW_PAYLOAD_ALIASES = ["url", "link", "payload", "text", "value", "content", "data", "qr", "destination"] as const;

const GS1_GTIN_ALIASES = ["gtin", "gtin14", "gtin13", "gtin12", "gtin8", "ean", "upc", "barcode"] as const;
const GS1_CPV_ALIASES = ["variant", "cpv", "product_variant", "ai22", "22"] as const;
const GS1_LOT_ALIASES = ["lot", "batch", "batch_lot", "lot_number", "ai10", "10"] as const;
const GS1_SERIAL_ALIASES = ["serial", "serial_number", "sn", "ai21", "21"] as const;
const GS1_EXPIRY_ALIASES = ["expiry", "exp", "expiration", "expiry_date", "expiration_date", "best_before", "ai17", "17"] as const;

const VCARD_FIRST_NAME_ALIASES = [
  "first_name",
  "firstname",
  "first",
  "given_name",
  "givenname",
  "fname",
  "name",
  "full_name",
  "fullname",
  "contact_name",
] as const;
const VCARD_LAST_NAME_ALIASES = ["last_name", "lastname", "last", "surname", "family_name", "familyname", "lname"] as const;
const VCARD_ORG_ALIASES = ["org", "organization", "organisation", "company", "company_name", "business", "employer"] as const;
const VCARD_TITLE_ALIASES = ["title", "job_title", "jobtitle", "role", "position", "designation"] as const;
const VCARD_PHONE_ALIASES = ["phone", "tel", "telephone", "mobile", "cell", "phone_number", "phonenumber"] as const;
const VCARD_EMAIL_ALIASES = ["email", "e_mail", "email_address", "emailaddress", "mail"] as const;
const VCARD_WEBSITE_ALIASES = ["website", "web", "url", "site", "homepage", "link"] as const;

const WIFI_SSID_ALIASES = ["ssid", "network", "network_name", "wifi", "wifi_name", "wi_fi", "wi_fi_name", "name"] as const;
const WIFI_PASSWORD_ALIASES = ["password", "pass", "passphrase", "psk", "key", "pwd", "wifi_password", "wi_fi_password"] as const;
const WIFI_ENCRYPTION_ALIASES = ["encryption", "security", "auth", "type", "enc", "wifi_security", "wi_fi_security", "protocol"] as const;
const WIFI_HIDDEN_ALIASES = ["hidden", "is_hidden", "hidden_ssid", "broadcast"] as const;

/** Auto-detects CSV/TSV column mappings for the active batch payload mode. */
export function detectBatchMapping(
  headers: string[],
  mode: BatchMode,
  opts?: { gs1Domain?: string; wifiDefaultEncryption?: WifiEncryption },
): BatchMapping {
  const norm = headers.map(normalizeHeaderKey);
  const captionCol = findHeaderIndex(norm, CAPTION_ALIASES);
  const explicitFilenameCol = findHeaderIndex(norm, FILENAME_ALIASES);

  const base: BatchMapping = {
    mode,
    payloadCol: headers.length > 1 ? 1 : 0,
    filenameCol: explicitFilenameCol,
    captionCol,
    gs1Domain: opts?.gs1Domain ?? "id.example.com",
    wifiDefaultEncryption: opts?.wifiDefaultEncryption ?? "WPA",
  };

  if (mode === "vcard") {
    const used = new Set<number>();
    const claim = (aliases: readonly string[]): number | null => {
      const idx = findHeaderIndex(norm, aliases, used);
      if (idx !== null) used.add(idx);
      return idx;
    };
    let vcardFirstNameCol = claim(VCARD_FIRST_NAME_ALIASES);
    const vcardLastNameCol = claim(VCARD_LAST_NAME_ALIASES);
    const vcardOrgCol = claim(VCARD_ORG_ALIASES);
    const vcardTitleCol = claim(VCARD_TITLE_ALIASES);
    const vcardPhoneCol = claim(VCARD_PHONE_ALIASES);
    const vcardEmailCol = claim(VCARD_EMAIL_ALIASES);
    const vcardWebsiteCol = claim(VCARD_WEBSITE_ALIASES);

    if (vcardFirstNameCol === null && vcardLastNameCol === null && headers.length > 0) {
      vcardFirstNameCol = 0;
    }

    return {
      ...base,
      payloadCol: vcardFirstNameCol ?? vcardLastNameCol ?? 0,
      filenameCol: explicitFilenameCol ?? vcardFirstNameCol ?? vcardLastNameCol,
      vcardFirstNameCol,
      vcardLastNameCol,
      vcardOrgCol,
      vcardTitleCol,
      vcardPhoneCol,
      vcardEmailCol,
      vcardWebsiteCol,
    };
  }

  if (mode === "wifi") {
    const used = new Set<number>();
    const claim = (aliases: readonly string[]): number | null => {
      const idx = findHeaderIndex(norm, aliases, used);
      if (idx !== null) used.add(idx);
      return idx;
    };
    const wifiSsidCol = claim(WIFI_SSID_ALIASES) ?? 0;
    used.add(wifiSsidCol);
    const wifiPasswordCol = claim(WIFI_PASSWORD_ALIASES);
    const wifiEncryptionCol = claim(WIFI_ENCRYPTION_ALIASES);
    const wifiHiddenCol = claim(WIFI_HIDDEN_ALIASES);

    return {
      ...base,
      payloadCol: wifiSsidCol,
      filenameCol: explicitFilenameCol ?? wifiSsidCol,
      wifiSsidCol,
      wifiPasswordCol,
      wifiEncryptionCol,
      wifiHiddenCol,
    };
  }

  if (mode === "gs1") {
    const used = new Set<number>();
    const claim = (aliases: readonly string[]): number | null => {
      const idx = findHeaderIndex(norm, aliases, used);
      if (idx !== null) used.add(idx);
      return idx;
    };
    const gs1GtinCol = claim(GS1_GTIN_ALIASES) ?? 0;
    used.add(gs1GtinCol);
    const gs1CpvCol = claim(GS1_CPV_ALIASES);
    const gs1LotCol = claim(GS1_LOT_ALIASES);
    const gs1SerialCol = claim(GS1_SERIAL_ALIASES);
    const gs1ExpiryCol = claim(GS1_EXPIRY_ALIASES);

    return {
      ...base,
      payloadCol: gs1GtinCol,
      filenameCol: explicitFilenameCol ?? gs1SerialCol ?? gs1GtinCol,
      gs1GtinCol,
      gs1CpvCol,
      gs1LotCol,
      gs1SerialCol,
      gs1ExpiryCol,
    };
  }

  // raw mode
  const detectedPayload = findHeaderIndex(norm, RAW_PAYLOAD_ALIASES);
  const payloadCol = detectedPayload ?? (headers.length > 1 ? 1 : 0);
  const rawFilenameCol =
    explicitFilenameCol !== null && explicitFilenameCol !== payloadCol
      ? explicitFilenameCol
      : headers.length > 1 && payloadCol !== 0
        ? 0
        : null;

  return {
    ...base,
    payloadCol,
    filenameCol: rawFilenameCol,
  };
}

function readOptionalCell(row: string[], col: number | null | undefined): string {
  if (col === null || col === undefined) return "";
  return sanitizeText(row[col] ?? "").trim();
}

export function resolveRowPayload(
  row: string[],
  mapping: BatchMapping,
  ec: ECLevel = "L",
): { ok: true; payload: string } | { ok: false; error: string } {
  if (mapping.mode === "gs1") {
    const gs1 = {
      domain: (mapping.gs1Domain ?? "").trim(),
      gtin: row[mapping.gs1GtinCol ?? mapping.payloadCol] ?? "",
      cpv: mapping.gs1CpvCol !== null && mapping.gs1CpvCol !== undefined ? (row[mapping.gs1CpvCol] ?? "") : "",
      lot: mapping.gs1LotCol !== null && mapping.gs1LotCol !== undefined ? (row[mapping.gs1LotCol] ?? "") : "",
      serial: mapping.gs1SerialCol !== null && mapping.gs1SerialCol !== undefined ? (row[mapping.gs1SerialCol] ?? "") : "",
      expiry: mapping.gs1ExpiryCol !== null && mapping.gs1ExpiryCol !== undefined ? (row[mapping.gs1ExpiryCol] ?? "") : "",
    };
    const firstError = Object.values(validateGs1Fields(gs1))[0];
    if (firstError) return { ok: false, error: firstError };
    return { ok: true, payload: buildGs1DigitalLink(gs1) };
  }

  if (mapping.mode === "vcard") {
    const form: FormState = {
      ...DEFAULT_FORMS,
      vcard: {
        firstName: readOptionalCell(row, mapping.vcardFirstNameCol),
        lastName: readOptionalCell(row, mapping.vcardLastNameCol),
        org: readOptionalCell(row, mapping.vcardOrgCol),
        title: readOptionalCell(row, mapping.vcardTitleCol),
        phone: readOptionalCell(row, mapping.vcardPhoneCol),
        email: readOptionalCell(row, mapping.vcardEmailCol),
        website: readOptionalCell(row, mapping.vcardWebsiteCol),
      },
    };
    const validation = validateFields("vcard", form, ec);
    if (validation.errors.length > 0) {
      return { ok: false, error: validation.errors[0] };
    }
    return { ok: true, payload: buildPayload("vcard", form) };
  }

  if (mapping.mode === "wifi") {
    const ssidCol = mapping.wifiSsidCol === undefined ? mapping.payloadCol : mapping.wifiSsidCol;
    const ssid = readOptionalCell(row, ssidCol);
    const password =
      mapping.wifiPasswordCol !== null && mapping.wifiPasswordCol !== undefined
        ? sanitizeText(row[mapping.wifiPasswordCol] ?? "")
        : "";
    const encryptionRaw =
      mapping.wifiEncryptionCol !== null && mapping.wifiEncryptionCol !== undefined
        ? row[mapping.wifiEncryptionCol]
        : undefined;
    const hiddenRaw =
      mapping.wifiHiddenCol !== null && mapping.wifiHiddenCol !== undefined
        ? row[mapping.wifiHiddenCol]
        : undefined;
    const form: FormState = {
      ...DEFAULT_FORMS,
      wifi: {
        ssid,
        password,
        encryption: normalizeWifiEncryption(encryptionRaw, mapping.wifiDefaultEncryption ?? "WPA"),
        hidden: normalizeWifiHidden(hiddenRaw),
      },
    };
    const validation = validateFields("wifi", form, ec);
    if (validation.errors.length > 0) {
      return { ok: false, error: validation.errors[0] };
    }
    return { ok: true, payload: buildPayload("wifi", form) };
  }

  const raw = sanitizeText(row[mapping.payloadCol] ?? "").trim();
  if (!raw) return { ok: false, error: "Empty payload cell" };
  return { ok: true, payload: raw };
}

function getRowErrorIdentifier(row: string[], mapping: BatchMapping): string {
  if (mapping.mode === "gs1") {
    return row[mapping.gs1GtinCol ?? mapping.payloadCol] ?? "";
  }
  if (mapping.mode === "vcard") {
    const first = readOptionalCell(row, mapping.vcardFirstNameCol);
    const last = readOptionalCell(row, mapping.vcardLastNameCol);
    return [first, last].filter(Boolean).join(" ");
  }
  if (mapping.mode === "wifi") {
    const ssidCol = mapping.wifiSsidCol === undefined ? mapping.payloadCol : mapping.wifiSsidCol;
    return ssidCol !== null ? (row[ssidCol] ?? "") : "";
  }
  return row[mapping.payloadCol] ?? "";
}

const YIELD_SLICE_MS = 14;
const PROGRESS_THROTTLE_MS = 55;
const MAX_IN_FLIGHT_ZIP_ENTRIES = 4;

class ZipWorkerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipWorkerError";
  }
}

interface BatchZipWriter {
  addDeflated(name: string, data: Uint8Array): Promise<void>;
  addStored(name: string, data: Uint8Array): Promise<void>;
  finish(): Promise<Uint8Array<ArrayBuffer>>;
  abort(): void;
  dispose(): void;
}

function toTransferableBuffer(data: Uint8Array): ArrayBuffer {
  if (
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
  ) {
    return data.buffer;
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy.buffer;
}

function createSyncZipWriter(): BatchZipWriter {
  const chunks: Uint8Array[] = [];
  let totalZipBytes = 0;
  let zipError: Error | null = null;
  const zipStream = new Zip((err, chunk) => {
    if (err) {
      zipError = err;
      return;
    }
    if (chunk.byteLength > 0) {
      chunks.push(chunk);
      totalZipBytes += chunk.byteLength;
    }
  });

  return {
    async addDeflated(name: string, data: Uint8Array): Promise<void> {
      const entry = new ZipDeflate(name, { level: 6 });
      zipStream.add(entry);
      entry.push(data, true);
      if (zipError) throw zipError;
    },
    async addStored(name: string, data: Uint8Array): Promise<void> {
      const entry = new ZipPassThrough(name);
      zipStream.add(entry);
      entry.push(data, true);
      if (zipError) throw zipError;
    },
    async finish(): Promise<Uint8Array<ArrayBuffer>> {
      zipStream.end();
      if (zipError) throw zipError;
      const zip = new Uint8Array(totalZipBytes);
      let offset = 0;
      for (const chunk of chunks) {
        zip.set(chunk, offset);
        offset += chunk.byteLength;
      }
      chunks.length = 0;
      return zip;
    },
    abort(): void {
      chunks.length = 0;
    },
    dispose(): void {
      chunks.length = 0;
    },
  };
}

function createBatchZipWriter(): BatchZipWriter {
  if (typeof Worker === "undefined") {
    return createSyncZipWriter();
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL("./batchZip.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return createSyncZipWriter();
  }

  let inFlight = 0;
  let nextId = 1;
  let fatalError: ZipWorkerError | null = null;
  let aborted = false;
  let terminated = false;
  const waiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];
  let finishPending: {
    resolve: (zip: Uint8Array<ArrayBuffer>) => void;
    reject: (err: Error) => void;
  } | null = null;

  const terminateWorker = (): void => {
    if (terminated) return;
    terminated = true;
    worker.terminate();
  };

  const failAll = (message: string): void => {
    if (aborted) return;
    const err = fatalError ?? new ZipWorkerError(message);
    fatalError = err;
    terminateWorker();
    while (waiters.length > 0) {
      waiters.shift()!.reject(err);
    }
    if (finishPending) {
      const pending = finishPending;
      finishPending = null;
      pending.reject(err);
    }
  };

  const post = (msg: BatchZipWorkerRequest, transfer?: Transferable[]): void => {
    if (transfer) {
      worker.postMessage(msg, transfer);
    } else {
      worker.postMessage(msg);
    }
  };

  worker.onmessage = (event: MessageEvent<BatchZipWorkerResponse>) => {
    const msg = event.data;
    if (!msg || aborted) return;

    if (msg.type === "ack") {
      inFlight = Math.max(0, inFlight - 1);
      while (inFlight < MAX_IN_FLIGHT_ZIP_ENTRIES && waiters.length > 0) {
        waiters.shift()!.resolve();
      }
      return;
    }

    if (msg.type === "done") {
      const pending = finishPending;
      finishPending = null;
      terminateWorker();
      pending?.resolve(new Uint8Array(msg.buffer));
      return;
    }

    if (msg.type === "error") {
      failAll(msg.message || "ZIP worker failed");
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    failAll(event.message || "ZIP worker error");
  };

  worker.onmessageerror = () => {
    failAll("ZIP worker message serialization error");
  };

  try {
    post({ type: "init" });
  } catch {
    terminateWorker();
    return createSyncZipWriter();
  }

  const enqueue = async (
    name: string,
    data: Uint8Array,
    mode: "deflate" | "store",
  ): Promise<void> => {
    if (fatalError) throw fatalError;
    if (aborted) return;

    while (inFlight >= MAX_IN_FLIGHT_ZIP_ENTRIES) {
      await new Promise<void>((resolve, reject) => {
        waiters.push({ resolve, reject });
      });
      if (fatalError) throw fatalError;
      if (aborted) return;
    }

    if (terminated) {
      throw new ZipWorkerError("ZIP worker terminated unexpectedly");
    }

    const buffer = toTransferableBuffer(data);
    const id = nextId++;
    inFlight++;
    try {
      post({ type: "add", id, name, data: buffer, mode }, [buffer]);
    } catch (err) {
      inFlight = Math.max(0, inFlight - 1);
      failAll(err instanceof Error ? err.message : "Failed to post entry to ZIP worker");
      throw fatalError!;
    }
  };

  return {
    addDeflated(name: string, data: Uint8Array): Promise<void> {
      return enqueue(name, data, "deflate");
    },
    addStored(name: string, data: Uint8Array): Promise<void> {
      return enqueue(name, data, "store");
    },
    finish(): Promise<Uint8Array<ArrayBuffer>> {
      if (fatalError) return Promise.reject(fatalError);
      if (aborted) return Promise.resolve(new Uint8Array(0));
      if (terminated) {
        return Promise.reject(new ZipWorkerError("ZIP worker terminated unexpectedly"));
      }
      return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
        finishPending = { resolve, reject };
        try {
          post({ type: "end" });
        } catch (err) {
          finishPending = null;
          failAll(err instanceof Error ? err.message : "Failed to finalize ZIP worker");
          reject(fatalError!);
        }
      });
    },
    abort(): void {
      if (aborted) return;
      aborted = true;
      if (!terminated) {
        try {
          post({ type: "abort" });
        } catch {
          // Worker may already be terminating or errored; proceed to terminate.
        }
        terminateWorker();
      }
      while (waiters.length > 0) {
        waiters.shift()!.resolve();
      }
      if (finishPending) {
        const pending = finishPending;
        finishPending = null;
        pending.resolve(new Uint8Array(0));
      }
    },
    dispose(): void {
      terminateWorker();
    },
  };
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function generateBatchZip(
  rows: string[][],
  mapping: BatchMapping,
  style: StyleState,
  opts: BatchRunOptions,
): Promise<{ zip: Uint8Array<ArrayBuffer>; results: BatchRowResult[] }> {
  const capped = rows.slice(0, BATCH_MAX_ROWS);
  const total = capped.length;
  const results: BatchRowResult[] = [];
  const usedLower = new Set<string>();

  if (opts.signal?.aborted) {
    return { zip: new Uint8Array(0), results };
  }

  const writer = createBatchZipWriter();
  const handleAbort = () => {
    writer.abort();
  };
  opts.signal?.addEventListener("abort", handleAbort, { once: true });

  let lastYieldAt = performance.now();
  async function maybeYield(): Promise<void> {
    if (performance.now() - lastYieldAt >= YIELD_SLICE_MS) {
      await yieldTick();
      lastYieldAt = performance.now();
    }
  }

  let lastProgressAt = -Infinity;
  let lastProgressDone = -1;
  function emitProgress(done: number, force = false): void {
    if (!opts.onProgress || done === lastProgressDone) return;
    const now = performance.now();
    if (force || now - lastProgressAt >= PROGRESS_THROTTLE_MS) {
      lastProgressAt = now;
      lastProgressDone = done;
      opts.onProgress(done, total);
    }
  }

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

  try {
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

      const resolved = resolveRowPayload(row, mapping, style.ec);
      if (!resolved.ok) {
        results.push({
          index: rowIndex,
          filename,
          payload: getRowErrorIdentifier(row, mapping),
          status: "error",
          decoded: "skipped",
          error: resolved.error,
        });
        emitProgress(rowIndex, rowIndex === total);
        await maybeYield();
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
        emitProgress(rowIndex, rowIndex === total);
        await maybeYield();
        continue;
      }

      const captionOverride =
        mapping.captionCol !== null && mapping.captionCol !== undefined
          ? (row[mapping.captionCol] ?? "").trim()
          : "";
      const rowStyle: StyleState = captionOverride
        ? { ...style, frameText: captionOverride }
        : style;

      try {
        const { grid, n } = await getCachedLogo(matrix);
        if (opts.signal?.aborted) break;
        const exportOpts = toExportRenderOptions(rowStyle, grid, n);

        let decodedStatus: "pass" | "fail" | "error" | "skipped" = "skipped";
        if (opts.verifyDecode) {
          const check = await verifyQRCanvasDecode(matrix, exportOpts, payload, {
            px: 512,
            fallbackBg: "#ffffff",
          });
          if (opts.signal?.aborted) break;
          decodedStatus = check.status;
        }

        const safeExportPx = clampExportPx(rowStyle.exportPx);

        if (opts.format === "svg" || opts.format === "svg+png") {
          const svg = renderSVG(matrix, exportOpts, safeExportPx);
          await writer.addDeflated(`${filename}.svg`, strToU8(svg));
          if (opts.signal?.aborted) break;
        }
        if (opts.format === "png" || opts.format === "svg+png") {
          const canvas = await renderCanvas(matrix, exportOpts, safeExportPx);
          const blob = await canvasToBlob(canvas);
          const buf = new Uint8Array(await blob.arrayBuffer());
          if (opts.signal?.aborted) break;
          // PNG is already zlib-compressed — pass-through (level 0) avoids wasted CPU
          await writer.addStored(`${filename}.png`, buf);
          if (opts.signal?.aborted) break;
        }
        if (opts.format === "pdf") {
          const pdfBytes = renderPDF(matrix, exportOpts, {
            widthMm: rowStyle.pdfWidthMm,
            cropMarks: rowStyle.pdfCropMarks,
          });
          await writer.addDeflated(`${filename}.pdf`, pdfBytes);
          if (opts.signal?.aborted) break;
        }
        if (opts.format === "eps") {
          const epsBytes = renderEPS(matrix, exportOpts, {
            widthMm: rowStyle.pdfWidthMm,
            cropMarks: rowStyle.pdfCropMarks,
          });
          await writer.addDeflated(`${filename}.eps`, epsBytes);
          if (opts.signal?.aborted) break;
        }

        results.push({
          index: rowIndex,
          filename,
          payload,
          status: "ok",
          decoded: decodedStatus,
        });
      } catch (err) {
        if (opts.signal?.aborted) break;
        if (err instanceof ZipWorkerError) throw err;
        results.push({
          index: rowIndex,
          filename,
          payload,
          status: "error",
          decoded: "skipped",
          error: err instanceof Error ? err.message : "Failed to render QR code",
        });
      }

      emitProgress(rowIndex, rowIndex === total);
      await maybeYield();
    }

    if (opts.signal?.aborted) {
      writer.abort();
      return { zip: new Uint8Array(0), results };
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
    await writer.addDeflated("manifest.csv", strToU8(manifestLines.join("\r\n")));
    if (opts.signal?.aborted) {
      writer.abort();
      return { zip: new Uint8Array(0), results };
    }

    const zip = await writer.finish();
    if (opts.signal?.aborted) {
      writer.abort();
      return { zip: new Uint8Array(0), results };
    }
    return { zip, results };
  } finally {
    opts.signal?.removeEventListener("abort", handleAbort);
    writer.dispose();
  }
}
