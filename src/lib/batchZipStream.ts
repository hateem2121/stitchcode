/**
 * Worker-safe streaming `fflate.Zip` accumulator shared by the dedicated ZIP
 * Web Worker, the main-thread synchronous fallback, and tests. Keep this module
 * free of DOM and React imports so Vite bundles `fflate` cleanly for both chunks.
 */
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

export type BatchZipEntryMode = "deflate" | "store";

export interface BatchZipStream {
  add(name: string, data: Uint8Array, mode: BatchZipEntryMode): void;
  addDeflated(name: string, data: Uint8Array): void;
  addStored(name: string, data: Uint8Array): void;
  finish(): Uint8Array<ArrayBuffer>;
  reset(): void;
}

export function createBatchZipStream(): BatchZipStream {
  let chunks: Uint8Array[] = [];
  let totalZipBytes = 0;
  let zipError: Error | null = null;
  let zipStream: Zip | null = new Zip((err, chunk) => {
    if (err) {
      zipError = err;
      return;
    }
    if (chunk.byteLength > 0) {
      chunks.push(chunk);
      totalZipBytes += chunk.byteLength;
    }
  });

  const reset = (): void => {
    zipStream = null;
    chunks = [];
    totalZipBytes = 0;
    zipError = null;
  };

  const add = (name: string, data: Uint8Array, mode: BatchZipEntryMode): void => {
    if (!zipStream) {
      throw new Error("ZIP stream is not initialized");
    }
    if (zipError) {
      throw zipError;
    }
    const entry =
      mode === "deflate"
        ? new ZipDeflate(name, { level: 6 })
        : new ZipPassThrough(name);
    zipStream.add(entry);
    entry.push(data, true);
    if (zipError) {
      throw zipError;
    }
  };

  return {
    add,
    addDeflated(name: string, data: Uint8Array): void {
      add(name, data, "deflate");
    },
    addStored(name: string, data: Uint8Array): void {
      add(name, data, "store");
    },
    finish(): Uint8Array<ArrayBuffer> {
      if (!zipStream) {
        throw new Error("ZIP stream is not initialized");
      }
      if (zipError) {
        throw zipError;
      }
      try {
        zipStream.end();
        if (zipError) {
          throw zipError;
        }
        const out = new Uint8Array(totalZipBytes);
        let offset = 0;
        for (const chunk of chunks) {
          out.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return out;
      } finally {
        reset();
      }
    },
    reset,
  };
}
