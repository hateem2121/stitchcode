/**
 * Dedicated Web Worker for Batch CSV → ZIP exports:
 * - Streaming mode (`init` / `add` / `end` / `abort`): keeps level-6 DEFLATE
 *   compression off the main UI thread for PNG, SVG+PNG, and decode-verified runs
 *   with bounded backpressure via per-entry `ack` replies.
 * - Vector-batch mode (`run-vector-batch`): runs pure-JS QR matrix encoding,
 *   SVG/PDF/EPS rendering, filename deduplication, `manifest.csv` generation, and
 *   streaming `fflate.Zip` compression inside the worker, requesting rasterized
 *   logo grids from the main thread once per distinct matrix size on demand.
 */
import { strToU8, zlibSync } from "fflate";
import { createBatchZipStream, type BatchZipStream } from "./batchZipStream";
import {
  buildManifestCsv,
  PROGRESS_THROTTLE_MS,
  resolveRowPayload,
  sanitizeFilename,
  type BatchMapping,
  type BatchRowResult,
  type VectorBatchFormat,
} from "./batchShared";
import { BATCH_MAX_ROWS } from "./capabilities";
import { createMatrix, renderSVG, type QRMatrix } from "./qr";
import { renderPDF } from "./pdf";
import { renderEPS } from "./eps";
import {
  clampExportPx,
  resolveLogoRegion,
  toExportRenderOptions,
  type StyleState,
} from "./style";

export type BatchZipWorkerRequest =
  | { type: "init" }
  | { type: "add"; id: number; name: string; data: ArrayBuffer; mode: "deflate" | "store" }
  | { type: "end" }
  | { type: "abort" }
  | {
      type: "run-vector-batch";
      rows: string[][];
      mapping: BatchMapping;
      style: StyleState;
      format: VectorBatchFormat;
    }
  | { type: "logo-response"; key: string; grid: ArrayBuffer; n: number }
  | { type: "logo-error"; key: string; message: string };

export type BatchZipWorkerResponse =
  | { type: "ack"; id: number }
  | { type: "done"; buffer: ArrayBuffer }
  | { type: "progress"; done: number; total: number }
  | { type: "logo-request"; key: string; n: number }
  | { type: "vector-batch-done"; buffer: ArrayBuffer; results: BatchRowResult[] }
  | { type: "error"; message: string };

interface WorkerGlobalScopeLike {
  onmessage: ((event: MessageEvent<BatchZipWorkerRequest>) => void) | null;
  postMessage(message: BatchZipWorkerResponse, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerGlobalScopeLike;

let zipStream: BatchZipStream | null = null;
let activeRunId = 0;
let pendingLogo: {
  key: string;
  resolve: (entry: { grid: Uint8Array; n: number }) => void;
  reject: (err: Error) => void;
} | null = null;

function clearPendingLogo(reason?: string): void {
  if (!pendingLogo) return;
  const current = pendingLogo;
  pendingLogo = null;
  if (reason) {
    current.reject(new Error(reason));
  }
}

function resetStream(): void {
  zipStream?.reset();
  zipStream = null;
}

function postWorkerError(err: unknown): void {
  clearPendingLogo("Worker error");
  resetStream();
  const message = err instanceof Error ? err.message : String(err || "ZIP worker error");
  scope.postMessage({ type: "error", message });
}

function requestLogoGrid(key: string, n: number): Promise<{ grid: Uint8Array; n: number }> {
  return new Promise((resolve, reject) => {
    pendingLogo = { key, resolve, reject };
    scope.postMessage({ type: "logo-request", key, n });
  });
}

async function runVectorBatch(
  msg: Extract<BatchZipWorkerRequest, { type: "run-vector-batch" }>,
  runId: number,
): Promise<void> {
  resetStream();
  const stream = createBatchZipStream();
  zipStream = stream;

  const { mapping, style, format } = msg;
  const capped = msg.rows.slice(0, BATCH_MAX_ROWS);
  const total = capped.length;
  const results: BatchRowResult[] = [];
  const usedLower = new Set<string>();
  const logoCache = new Map<string, { grid: Uint8Array; n: number }>();

  let lastProgressAt = -Infinity;
  let lastProgressDone = -1;
  const emitProgress = (done: number, force = false): void => {
    if (runId !== activeRunId || done === lastProgressDone) return;
    const now = performance.now();
    if (force || now - lastProgressAt >= PROGRESS_THROTTLE_MS) {
      lastProgressAt = now;
      lastProgressDone = done;
      scope.postMessage({ type: "progress", done, total });
    }
  };

  const getCachedLogo = async (
    matrix: QRMatrix,
  ): Promise<{ grid: Uint8Array | null; n: number }> => {
    if (!style.logo) return { grid: null, n: 0 };
    const { n } = resolveLogoRegion(matrix, style.logoMode, style.logoScale, style.ec);
    const key = `${matrix.size}:${n}:${style.logoMode}`;
    const hit = logoCache.get(key);
    if (hit) return hit;
    const entry = await requestLogoGrid(key, n);
    if (runId === activeRunId) {
      logoCache.set(key, entry);
    }
    return entry;
  };

  try {
    for (let i = 0; i < total; i++) {
      if (runId !== activeRunId) return;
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
        continue;
      }

      const captionOverride =
        mapping.captionCol !== null && mapping.captionCol !== undefined
          ? (row[mapping.captionCol] ?? "").trim()
          : "";
      const rowStyle: StyleState = captionOverride
        ? { ...style, frameText: captionOverride }
        : style;

      let entryName: string;
      let entryBytes: Uint8Array;
      try {
        const { grid, n } = await getCachedLogo(matrix);
        if (runId !== activeRunId) return;
        const exportOpts = toExportRenderOptions(rowStyle, grid, n);
        const safeExportPx = clampExportPx(rowStyle.exportPx);

        if (format === "svg") {
          entryName = `${filename}.svg`;
          entryBytes = strToU8(renderSVG(matrix, exportOpts, safeExportPx));
        } else if (format === "pdf") {
          entryName = `${filename}.pdf`;
          entryBytes = renderPDF(matrix, exportOpts, {
            widthMm: rowStyle.pdfWidthMm,
            cropMarks: rowStyle.pdfCropMarks,
            colorSpace: rowStyle.pdfColorSpace,
            compressStream: zlibSync,
          });
        } else {
          entryName = `${filename}.eps`;
          entryBytes = renderEPS(matrix, exportOpts, {
            widthMm: rowStyle.pdfWidthMm,
            cropMarks: rowStyle.pdfCropMarks,
            colorSpace: rowStyle.pdfColorSpace,
          });
        }
      } catch (err) {
        if (runId !== activeRunId) return;
        results.push({
          index: rowIndex,
          filename,
          payload,
          status: "error",
          decoded: "skipped",
          error: err instanceof Error ? err.message : "Failed to render QR code",
        });
        emitProgress(rowIndex, rowIndex === total);
        continue;
      }

      if (runId !== activeRunId) return;
      if (format === "pdf") {
        // PDF content stream is already FlateDecode-compressed — pass-through avoids double DEFLATE
        stream.addStored(entryName, entryBytes);
      } else {
        stream.addDeflated(entryName, entryBytes);
      }

      results.push({
        index: rowIndex,
        filename,
        payload,
        status: "ok",
        decoded: "skipped",
      });
      emitProgress(rowIndex, rowIndex === total);
    }

    if (runId !== activeRunId) return;
    stream.addDeflated("manifest.csv", strToU8(buildManifestCsv(results)));
    const out = stream.finish();
    if (runId !== activeRunId) return;
    resetStream();
    scope.postMessage(
      { type: "vector-batch-done", buffer: out.buffer, results },
      [out.buffer],
    );
  } catch (err) {
    if (runId !== activeRunId) return;
    postWorkerError(err);
  }
}

scope.onmessage = (event: MessageEvent<BatchZipWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "init") {
    activeRunId++;
    clearPendingLogo("Superseded by init");
    resetStream();
    zipStream = createBatchZipStream();
    return;
  }

  if (msg.type === "abort") {
    activeRunId++;
    clearPendingLogo("Aborted");
    resetStream();
    return;
  }

  if (msg.type === "logo-response") {
    if (pendingLogo && pendingLogo.key === msg.key) {
      const current = pendingLogo;
      pendingLogo = null;
      current.resolve({ grid: new Uint8Array(msg.grid), n: msg.n });
    }
    return;
  }

  if (msg.type === "logo-error") {
    if (pendingLogo && pendingLogo.key === msg.key) {
      const current = pendingLogo;
      pendingLogo = null;
      current.reject(new Error(msg.message || "Failed to rasterize logo"));
    }
    return;
  }

  if (msg.type === "run-vector-batch") {
    activeRunId++;
    clearPendingLogo("Superseded by new vector batch");
    const runId = activeRunId;
    void runVectorBatch(msg, runId);
    return;
  }

  if (msg.type === "add") {
    if (!zipStream) {
      postWorkerError(new Error("ZIP stream is not initialized"));
      return;
    }
    try {
      const bytes = new Uint8Array(msg.data);
      zipStream.add(msg.name, bytes, msg.mode);
      scope.postMessage({ type: "ack", id: msg.id });
    } catch (err) {
      postWorkerError(err);
    }
    return;
  }

  if (msg.type === "end") {
    if (!zipStream) {
      postWorkerError(new Error("ZIP stream is not initialized"));
      return;
    }
    try {
      const out = zipStream.finish();
      resetStream();
      scope.postMessage({ type: "done", buffer: out.buffer }, [out.buffer]);
    } catch (err) {
      postWorkerError(err);
    }
  }
};
