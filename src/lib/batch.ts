/**
 * Offline Batch CSV/TSV → ZIP QR generator for Print Pro (hangtags, care
 * labels, serialized SKUs, event badges). Runs 100% locally in the browser
 * using `fflate` for DEFLATE ZIP packaging.
 */
import { strToU8, zlibSync } from "fflate";
import { createBatchZipStream } from "./batchZipStream";
import type { BatchZipWorkerRequest, BatchZipWorkerResponse } from "./batchZip.worker";
import {
  buildManifestCsv,
  isSameBatchPreview,
  isVectorBatchFormat,
  PROGRESS_THROTTLE_MS,
  resolveRowPayload,
  sanitizeFilename,
  type BatchMapping,
  type BatchPreviewSnapshot,
  type BatchRowResult,
  type VectorBatchFormat,
} from "./batchShared";
import {
  canvasToBlob,
  createMatrix,
  renderCanvas,
  renderSVG,
  type QRMatrix,
} from "./qr";
import { renderPDF } from "./pdf";
import { renderEPS } from "./eps";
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

export {
  BATCH_MAX_ROWS,
  BATCH_FORMATS,
  isSameBatchPreview,
  sanitizeFilename,
  resolveRowPayload,
  type BatchFormat,
  type BatchMapping,
  type BatchPreviewSnapshot,
  type BatchRowResult,
};

interface ParsedTable {
  headers: string[];
  rows: string[][];
  delimiter: "," | "\t" | ";";
  totalRowCount: number;
  truncated: boolean;
}

const CHAR_QUOTE = 34; // '"'
const CHAR_CR = 13; // '\r'
const CHAR_LF = 10; // '\n'

function isWhitespaceCode(code: number): boolean {
  if (code < 128) {
    return code === 0x20 || (code >= 0x09 && code <= 0x0d);
  }
  return (
    code === 0xa0 ||
    code === 0xfeff ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

function finalizeField(
  source: string,
  prefix: string,
  segmentStart: number,
  end: number,
): string {
  if (segmentStart === -1) return prefix;
  const tail = source.slice(segmentStart, end);
  return prefix.length === 0 ? tail : prefix + tail;
}

/** Linear-time outer blank-line stripper (avoids regex backtracking while preserving leading/trailing `\t` on TSV rows). */
function stripOuterBlankLines(input: string): string {
  const s = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const len = s.length;
  let start = 0;
  while (start < len) {
    let lineEnd = start;
    let onlySpaces = true;
    while (lineEnd < len) {
      const ch = s.charCodeAt(lineEnd);
      if (ch === CHAR_LF || ch === CHAR_CR) break;
      if (ch !== 0x20) onlySpaces = false;
      lineEnd++;
    }
    if (!onlySpaces || lineEnd === len) break;
    start = lineEnd + (s.charCodeAt(lineEnd) === CHAR_CR && s.charCodeAt(lineEnd + 1) === CHAR_LF ? 2 : 1);
  }
  let end = len;
  while (end > start) {
    let lineStart = end;
    let onlySpaces = true;
    while (lineStart > start) {
      const ch = s.charCodeAt(lineStart - 1);
      if (ch === CHAR_LF || ch === CHAR_CR) break;
      if (ch !== 0x20) onlySpaces = false;
      lineStart--;
    }
    if (!onlySpaces || lineStart === start) break;
    end = lineStart - (lineStart >= 2 && s.charCodeAt(lineStart - 1) === CHAR_LF && s.charCodeAt(lineStart - 2) === CHAR_CR ? 2 : 1);
  }
  return s.slice(start, end);
}

/** RFC 4180 CSV/TSV/semicolon parser with automatic delimiter detection, quoted
 *  commas, escaped double quotes, and CRLF/LF handling. Preserves leading/trailing
 *  tabs on empty TSV cells. Materializes at most BATCH_MAX_ROWS (+ optional header)
 *  rows and counts overflow rows with zero per-cell allocations. */
export function parseBatchTable(input: string, hasHeader = true): ParsedTable {
  // Strip BOM and outer blank lines ONLY — never .trim(), which destroys leading/trailing \t empty TSV cells
  const cleaned = stripOuterBlankLines(input);
  if (!cleaned.trim()) return { headers: [], rows: [], delimiter: ",", totalRowCount: 0, truncated: false };

  const firstLineEnd = cleaned.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? cleaned : cleaned.slice(0, firstLineEnd);
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const delimiter: "," | "\t" | ";" =
    tabs > commas && tabs >= semis ? "\t" : semis > commas && commas === 0 ? ";" : ",";
  const delimCode = delimiter.charCodeAt(0);

  const len = cleaned.length;
  const maxKeptRows = hasHeader ? BATCH_MAX_ROWS + 1 : BATCH_MAX_ROWS;
  const keptRows: string[][] = [];
  let totalNonEmptyRows = 0;
  let colCount = 0;

  let row: string[] = [];
  let fieldPrefix = "";
  let segmentStart = -1;
  let inQuotes = false;
  let i = 0;

  // Pass 1: slice-based parsing for kept rows up to maxKeptRows
  for (; i < len; i++) {
    const code = cleaned.charCodeAt(i);
    if (inQuotes) {
      if (code === CHAR_QUOTE) {
        if (cleaned.charCodeAt(i + 1) === CHAR_QUOTE) {
          const slice = cleaned.slice(segmentStart, i + 1);
          fieldPrefix = fieldPrefix.length === 0 ? slice : fieldPrefix + slice;
          i++;
          segmentStart = i + 1;
        } else {
          const slice = cleaned.slice(segmentStart, i);
          fieldPrefix = fieldPrefix.length === 0 ? slice : fieldPrefix + slice;
          segmentStart = -1;
          inQuotes = false;
        }
      }
    } else if (code === CHAR_QUOTE && fieldPrefix.length === 0 && segmentStart === -1) {
      inQuotes = true;
      segmentStart = i + 1;
    } else if (code === delimCode) {
      row.push(finalizeField(cleaned, fieldPrefix, segmentStart, i).trim());
      fieldPrefix = "";
      segmentStart = -1;
    } else if (code === CHAR_CR || code === CHAR_LF) {
      const fieldEnd = i;
      if (code === CHAR_CR && cleaned.charCodeAt(i + 1) === CHAR_LF) i++;
      row.push(finalizeField(cleaned, fieldPrefix, segmentStart, fieldEnd).trim());
      if (row.some((c) => c.length > 0)) {
        keptRows.push(row);
        totalNonEmptyRows++;
        if (row.length > colCount) colCount = row.length;
        if (keptRows.length === maxKeptRows) {
          i++;
          row = [];
          fieldPrefix = "";
          segmentStart = -1;
          break;
        }
      }
      row = [];
      fieldPrefix = "";
      segmentStart = -1;
    } else if (segmentStart === -1) {
      segmentStart = i;
    }
  }

  if (keptRows.length < maxKeptRows) {
    // Reached end of input during Pass 1; flush final row
    row.push(finalizeField(cleaned, fieldPrefix, segmentStart, len).trim());
    if (row.some((c) => c.length > 0)) {
      keptRows.push(row);
      totalNonEmptyRows++;
      if (row.length > colCount) colCount = row.length;
    }
  } else if (i < len) {
    // Pass 2: zero-allocation counting pass for rows past maxKeptRows
    let rowCols = 0;
    let rowHasNonEmpty = false;
    let fieldHasChar = false;
    inQuotes = false;

    for (; i < len; i++) {
      const code = cleaned.charCodeAt(i);
      if (inQuotes) {
        if (code === CHAR_QUOTE) {
          if (cleaned.charCodeAt(i + 1) === CHAR_QUOTE) {
            fieldHasChar = true;
            rowHasNonEmpty = true;
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          fieldHasChar = true;
          if (!rowHasNonEmpty && !isWhitespaceCode(code)) {
            rowHasNonEmpty = true;
          }
        }
      } else if (code === CHAR_QUOTE && !fieldHasChar) {
        inQuotes = true;
      } else if (code === delimCode) {
        rowCols++;
        fieldHasChar = false;
      } else if (code === CHAR_CR || code === CHAR_LF) {
        if (code === CHAR_CR && cleaned.charCodeAt(i + 1) === CHAR_LF) i++;
        rowCols++;
        if (rowHasNonEmpty) {
          totalNonEmptyRows++;
          if (rowCols > colCount) colCount = rowCols;
        }
        rowCols = 0;
        rowHasNonEmpty = false;
        fieldHasChar = false;
      } else {
        fieldHasChar = true;
        if (!rowHasNonEmpty && !isWhitespaceCode(code)) {
          rowHasNonEmpty = true;
        }
      }
    }

    rowCols++;
    if (rowHasNonEmpty) {
      totalNonEmptyRows++;
      if (rowCols > colCount) colCount = rowCols;
    }
  }

  if (keptRows.length === 0) {
    return { headers: [], rows: [], delimiter, totalRowCount: 0, truncated: false };
  }

  const normalizeRow = (r: string[]) => {
    if (r.length === colCount) return r;
    while (r.length < colCount) r.push("");
    return r;
  };

  if (hasHeader) {
    const headers = normalizeRow(keptRows[0]).map((h, idx) => h || `Column ${idx + 1}`);
    const rows = keptRows.slice(1).map(normalizeRow);
    const totalRowCount = totalNonEmptyRows - 1;
    return {
      headers,
      rows,
      delimiter,
      totalRowCount,
      truncated: totalRowCount > BATCH_MAX_ROWS,
    };
  }

  const headers = Array.from({ length: colCount }, (_, idx) => `Column ${idx + 1}`);
  const rows = keptRows.map(normalizeRow);
  return {
    headers,
    rows,
    delimiter,
    totalRowCount: totalNonEmptyRows,
    truncated: totalNonEmptyRows > BATCH_MAX_ROWS,
  };
}

export interface DetectedBatchColumns {
  payloadCol: number;
  filenameCol: number | null;
  captionCol: number | null;
  gs1GtinCol: number;
  gs1CpvCol: number | null;
  gs1LotCol: number | null;
  gs1SerialCol: number | null;
  gs1ExpiryCol: number | null;
}

/** Smart header auto-mapper for pasted/uploaded CSV & TSV tables. */
export function autoDetectBatchMapping(
  headers: string[],
  mode: "raw" | "gs1",
): DetectedBatchColumns {
  const norm = headers.map((h) => h.toLowerCase().trim());
  const findCol = (re: RegExp, exclude = new Set<number>()): number | null => {
    const idx = norm.findIndex((h, i) => !exclude.has(i) && re.test(h));
    return idx >= 0 ? idx : null;
  };

  const captionCol = findCol(/\b(caption|cta|label|footer|frame|headline|tag_text)\b/);
  const used = new Set<number>();
  if (captionCol !== null) used.add(captionCol);

  if (mode === "gs1") {
    const gs1GtinCol = findCol(/(gtin|ean|upc|barcode|ai01)/, used) ?? 0;
    used.add(gs1GtinCol);
    const gs1CpvCol = findCol(/(cpv|variant|season|color|colour|size|ai22)/, used);
    if (gs1CpvCol !== null) used.add(gs1CpvCol);
    const gs1LotCol = findCol(/(lot|batch|ai10)/, used);
    if (gs1LotCol !== null) used.add(gs1LotCol);
    const gs1SerialCol = findCol(/(serial|sn|s\/n|unit|ai21)/, used);
    if (gs1SerialCol !== null) used.add(gs1SerialCol);
    const gs1ExpiryCol = findCol(/(exp|expiry|expiration|best.?before|ai17)/, used);
    if (gs1ExpiryCol !== null) used.add(gs1ExpiryCol);
    const filenameCol =
      findCol(/\b(file|filename|name|sku|id|code)\b/) ?? gs1SerialCol ?? gs1GtinCol;
    return {
      payloadCol: gs1GtinCol,
      filenameCol,
      captionCol,
      gs1GtinCol,
      gs1CpvCol,
      gs1LotCol,
      gs1SerialCol,
      gs1ExpiryCol,
    };
  }

  const payloadCol =
    findCol(/(url|link|href|payload|target|uri|website|destination|data|text)/, used) ??
    (headers.length > 1 ? 1 : 0);
  used.add(payloadCol);
  const filenameCol = findCol(/(file|filename|sku|name|id|code|slug)/, used) ?? (payloadCol === 0 ? null : 0);
  return {
    payloadCol,
    filenameCol,
    captionCol,
    gs1GtinCol: 0,
    gs1CpvCol: null,
    gs1LotCol: null,
    gs1SerialCol: null,
    gs1ExpiryCol: null,
  };
}

interface BatchRunOptions {
  format: BatchFormat;
  verifyDecode: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export function resolveBatchSampleRow(
  rows: string[][],
  mapping: BatchMapping,
  requestedIndex: number,
): BatchPreviewSnapshot {
  const totalRows = rows.length;
  if (totalRows === 0) {
    return {
      hasRows: false,
      rowIndex: 0,
      totalRows: 0,
      filename: "",
      payload: "",
      captionOverride: "",
      error: null,
    };
  }

  const rowIndex = Math.min(Math.max(0, requestedIndex), totalRows - 1);
  const row = rows[rowIndex];
  const rawName =
    mapping.filenameCol !== null && mapping.filenameCol !== undefined
      ? (row[mapping.filenameCol] ?? "")
      : "";
  const filename = sanitizeFilename(rawName, rowIndex + 1);
  const captionOverride =
    mapping.captionCol !== null && mapping.captionCol !== undefined
      ? (row[mapping.captionCol] ?? "").trim()
      : "";
  const resolved = resolveRowPayload(row, mapping);

  if (!resolved.ok) {
    return {
      hasRows: true,
      rowIndex,
      totalRows,
      filename,
      payload: "",
      captionOverride,
      error: resolved.error,
    };
  }

  return {
    hasRows: true,
    rowIndex,
    totalRows,
    filename,
    payload: resolved.payload,
    captionOverride,
    error: null,
  };
}

const YIELD_SLICE_MS = 14;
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
  const stream = createBatchZipStream();

  return {
    async addDeflated(name: string, data: Uint8Array): Promise<void> {
      stream.addDeflated(name, data);
    },
    async addStored(name: string, data: Uint8Array): Promise<void> {
      stream.addStored(name, data);
    },
    async finish(): Promise<Uint8Array<ArrayBuffer>> {
      return stream.finish();
    },
    abort(): void {
      stream.reset();
    },
    dispose(): void {
      stream.reset();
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

function runVectorBatchInWorker(
  capped: string[][],
  mapping: BatchMapping,
  style: StyleState,
  format: VectorBatchFormat,
  opts: BatchRunOptions,
): Promise<{ zip: Uint8Array<ArrayBuffer>; results: BatchRowResult[] }> | null {
  if (typeof Worker === "undefined") {
    return null;
  }

  let worker: Worker;
  try {
    worker = new Worker(new URL("./batchZip.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }

  let settled = false;
  let terminated = false;

  const terminateWorker = (): void => {
    if (terminated) return;
    terminated = true;
    worker.terminate();
  };

  let resolvePromise!: (value: { zip: Uint8Array<ArrayBuffer>; results: BatchRowResult[] }) => void;
  let rejectPromise!: (err: Error) => void;
  const promise = new Promise<{ zip: Uint8Array<ArrayBuffer>; results: BatchRowResult[] }>(
    (resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    },
  );

  const cleanup = (): void => {
    opts.signal?.removeEventListener("abort", handleAbort);
    terminateWorker();
  };

  const fail = (message: string): void => {
    if (settled) return;
    settled = true;
    cleanup();
    rejectPromise(new ZipWorkerError(message));
  };

  const handleAbort = (): void => {
    if (settled) return;
    settled = true;
    if (!terminated) {
      try {
        worker.postMessage({ type: "abort" } satisfies BatchZipWorkerRequest);
      } catch {
        // Worker may already be terminating or errored; proceed to terminate.
      }
    }
    cleanup();
    resolvePromise({ zip: new Uint8Array(0), results: [] });
  };

  opts.signal?.addEventListener("abort", handleAbort, { once: true });

  worker.onmessage = (event: MessageEvent<BatchZipWorkerResponse>) => {
    const msg = event.data;
    if (!msg || settled) return;

    if (msg.type === "progress") {
      opts.onProgress?.(msg.done, msg.total);
      return;
    }

    if (msg.type === "logo-request") {
      if (!style.logo) {
        try {
          worker.postMessage({
            type: "logo-error",
            key: msg.key,
            message: "No logo configured",
          } satisfies BatchZipWorkerRequest);
        } catch (err) {
          fail(err instanceof Error ? err.message : "Failed to reply to logo request");
        }
        return;
      }

      void rasterizeLogoGrid(style.logo, msg.n, {
        mode: style.logoMode,
        threshold: style.logoThreshold,
        bg: style.bg,
        transparentBg: style.transparentBg,
        edge: style.logoEdge,
        brightness: style.logoBrightness,
        contrast: style.logoContrast,
        fade: style.logoFade,
      }).then(
        (grid) => {
          if (settled || terminated) return;
          const buffer = toTransferableBuffer(grid);
          try {
            worker.postMessage(
              {
                type: "logo-response",
                key: msg.key,
                grid: buffer,
                n: msg.n,
              } satisfies BatchZipWorkerRequest,
              [buffer],
            );
          } catch (err) {
            fail(err instanceof Error ? err.message : "Failed to post logo grid to ZIP worker");
          }
        },
        (err) => {
          if (settled || terminated) return;
          const message = err instanceof Error ? err.message : "Failed to rasterize logo";
          try {
            worker.postMessage({
              type: "logo-error",
              key: msg.key,
              message,
            } satisfies BatchZipWorkerRequest);
          } catch (postErr) {
            fail(
              postErr instanceof Error ? postErr.message : "Failed to post logo error to ZIP worker",
            );
          }
        },
      );
      return;
    }

    if (msg.type === "vector-batch-done") {
      settled = true;
      cleanup();
      resolvePromise({
        zip: new Uint8Array(msg.buffer),
        results: msg.results,
      });
      return;
    }

    if (msg.type === "error") {
      fail(msg.message || "ZIP worker failed");
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    fail(event.message || "ZIP worker error");
  };

  worker.onmessageerror = () => {
    fail("ZIP worker message serialization error");
  };

  // Avoid structured-cloning large base64 logo data URLs into the worker;
  // the worker only checks truthiness and requests rasterized grids on demand.
  const workerStyle: StyleState = style.logo ? { ...style, logo: "1" } : style;

  try {
    worker.postMessage({
      type: "run-vector-batch",
      rows: capped,
      mapping,
      style: workerStyle,
      format,
    } satisfies BatchZipWorkerRequest);
  } catch {
    settled = true;
    cleanup();
    return null;
  }

  return promise;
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

  let useStreamingWorker = true;
  if (isVectorBatchFormat(opts.format) && !opts.verifyDecode) {
    const workerRun = runVectorBatchInWorker(capped, mapping, style, opts.format, opts);
    if (workerRun) {
      return workerRun;
    }
    // Worker unavailable or failed to initialize — fall back directly to synchronous loop.
    useStreamingWorker = false;
  }

  const writer = useStreamingWorker ? createBatchZipWriter() : createSyncZipWriter();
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
          // Release backing store immediately so 500x 4096px runs don't spike GPU/RAM heap
          canvas.width = 0;
          canvas.height = 0;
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
            colorSpace: rowStyle.pdfColorSpace,
            compressStream: zlibSync,
          });
          // PDF content stream is already FlateDecode-compressed — pass-through avoids double DEFLATE
          await writer.addStored(`${filename}.pdf`, pdfBytes);
          if (opts.signal?.aborted) break;
        }
        if (opts.format === "eps") {
          const epsBytes = renderEPS(matrix, exportOpts, {
            widthMm: rowStyle.pdfWidthMm,
            cropMarks: rowStyle.pdfCropMarks,
            colorSpace: rowStyle.pdfColorSpace,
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

    await writer.addDeflated("manifest.csv", strToU8(buildManifestCsv(results)));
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
