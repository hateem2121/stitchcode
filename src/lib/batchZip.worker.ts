/**
 * Dedicated Web Worker for streaming `fflate.Zip` compression during Batch CSV → ZIP
 * exports. Keeps level-6 DEFLATE compression off the main UI thread while preserving
 * exact ZIP output and supporting bounded backpressure via per-entry `ack` replies.
 */
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

export type BatchZipWorkerRequest =
  | { type: "init" }
  | { type: "add"; id: number; name: string; data: ArrayBuffer; mode: "deflate" | "store" }
  | { type: "end" }
  | { type: "abort" };

export type BatchZipWorkerResponse =
  | { type: "ack"; id: number }
  | { type: "done"; buffer: ArrayBuffer }
  | { type: "error"; message: string };

interface WorkerGlobalScopeLike {
  onmessage: ((event: MessageEvent<BatchZipWorkerRequest>) => void) | null;
  postMessage(message: BatchZipWorkerResponse, transfer?: Transferable[]): void;
}

const scope = globalThis as unknown as WorkerGlobalScopeLike;

let zipStream: Zip | null = null;
let chunks: Uint8Array[] = [];
let totalZipBytes = 0;
let zipError: Error | null = null;

function resetStream(): void {
  zipStream = null;
  chunks = [];
  totalZipBytes = 0;
  zipError = null;
}

function postWorkerError(err: unknown): void {
  resetStream();
  const message = err instanceof Error ? err.message : String(err || "ZIP worker error");
  scope.postMessage({ type: "error", message });
}

scope.onmessage = (event: MessageEvent<BatchZipWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === "init") {
    resetStream();
    zipStream = new Zip((err, chunk) => {
      if (err) {
        zipError = err;
        return;
      }
      if (chunk.byteLength > 0) {
        chunks.push(chunk);
        totalZipBytes += chunk.byteLength;
      }
    });
    return;
  }

  if (msg.type === "abort") {
    resetStream();
    return;
  }

  if (msg.type === "add") {
    if (!zipStream) {
      postWorkerError(new Error("ZIP stream is not initialized"));
      return;
    }
    try {
      const bytes = new Uint8Array(msg.data);
      const entry =
        msg.mode === "deflate"
          ? new ZipDeflate(msg.name, { level: 6 })
          : new ZipPassThrough(msg.name);
      zipStream.add(entry);
      entry.push(bytes, true);
      if (zipError) throw zipError;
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
      zipStream.end();
      if (zipError) throw zipError;
      const out = new Uint8Array(totalZipBytes);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resetStream();
      scope.postMessage({ type: "done", buffer: out.buffer }, [out.buffer]);
    } catch (err) {
      postWorkerError(err);
    }
  }
};
