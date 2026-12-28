/**
 * QR decoding for the "we scanned it for you" self-check.
 *
 * Uses the native BarcodeDetector API when the browser provides it and falls
 * back to the `barcode-detector` ponyfill (ZXing-C++ compiled to WASM) where
 * it doesn't (Firefox, Safari, Linux/Windows Chromium & Electron).
 *
 * Offline-first invariant: the `.wasm` binary is bundled locally via Vite's
 * `?url` asset import and wired through `prepareZXingModule`, so the decoder
 * NEVER fetches from jsDelivr or any external CDN.
 *
 * For native `BarcodeDetector` backends that may not invert automatically,
 * one inverted pass is tried when pass 1 returns empty — some exports
 * legitimately use a light-on-dark palette. The `barcode-detector` ponyfill
 * (ZXing-WASM) already enables `tryInvert: true` on pass 1, so manual pixel
 * inversion is skipped for it.
 */

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: ImageData): Promise<Array<DetectedBarcode>>;
}

interface BarcodeDetectorCtor {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Thrown when the decoder backend cannot initialize or run (e.g. WASM blocked
 *  by CSP) — distinct from returning `null` (which means the decoder ran cleanly
 *  and found no readable QR code). */
export class DecodeUnavailableError extends Error {
  constructor(message = "QR decoder backend is unavailable", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DecodeUnavailableError";
  }
}

interface DetectorBackend {
  detector: BarcodeDetectorLike;
  /** True when the backend already retries inverted polarity internally (ZXing-WASM `tryInvert: true`). */
  handlesInvertInternally: boolean;
  isNative: boolean;
}

let detectorPromise: Promise<DetectorBackend> | null = null;
let ponyfillPromise: Promise<DetectorBackend> | null = null;
let wasmBinaryOverride: ArrayBuffer | null = null;

/** Reset the cached detector instance (used by tests and configuration hooks). */
export function resetDecoderCache(): void {
  detectorPromise = null;
  ponyfillPromise = null;
}

/** Supply raw `zxing_reader.wasm` bytes directly (used in Node/Vitest where
 *  `fetch()` cannot read local filesystem asset URLs) and reset the cache. */
export function configureZXingBinary(binary: ArrayBuffer | null): void {
  wasmBinaryOverride = binary;
  detectorPromise = null;
  ponyfillPromise = null;
}

function getPonyfillDetector(): Promise<DetectorBackend> {
  ponyfillPromise ??= (async () => {
    const [{ BarcodeDetector, prepareZXingModule }, { default: localWasmUrl }] = await Promise.all([
      import("barcode-detector/ponyfill"),
      import("zxing-wasm/reader/zxing_reader.wasm?url"),
    ]);

    prepareZXingModule({
      overrides: wasmBinaryOverride
        ? { wasmBinary: wasmBinaryOverride }
        : {
            locateFile: (path: string, prefix: string) =>
              path.endsWith(".wasm") ? localWasmUrl : prefix + path,
          },
    });

    return {
      detector: new BarcodeDetector({ formats: ["qr_code"] }),
      handlesInvertInternally: true,
      isNative: false,
    };
  })().catch((err) => {
    ponyfillPromise = null;
    throw new DecodeUnavailableError("Failed to initialize local QR decoder", { cause: err });
  });
  return ponyfillPromise;
}

function getDetector(): Promise<DetectorBackend> {
  detectorPromise ??= (async () => {
    const native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (native) {
      try {
        let supported = true;
        if (typeof native.getSupportedFormats === "function") {
          const formats = await native.getSupportedFormats();
          supported = formats.includes("qr_code");
        }
        if (supported) {
          return {
            detector: new native({ formats: ["qr_code"] }),
            handlesInvertInternally: false,
            isNative: true,
          };
        }
      } catch {
        /* fall through to local ZXing-WASM ponyfill */
      }
    }

    return getPonyfillDetector();
  })().catch((err) => {
    detectorPromise = null;
    if (err instanceof DecodeUnavailableError) throw err;
    throw new DecodeUnavailableError("Failed to initialize local QR decoder", { cause: err });
  });
  return detectorPromise;
}

/** Invert luminance of an ImageData copy (alpha preserved). */
function invert(image: ImageData): ImageData {
  const out = new Uint8ClampedArray(image.data);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 255 - out[i];
    out[i + 1] = 255 - out[i + 1];
    out[i + 2] = 255 - out[i + 2];
  }
  return new ImageData(out, image.width, image.height);
}

export interface DecodeQROptions {
  /** When false, skip inverted-polarity retry so light-on-dark codes don't falsely pass standard phone scan checks. Defaults to true. */
  allowInvert?: boolean;
}

async function runDetect(
  backend: DetectorBackend,
  image: ImageData,
  allowInvert = true,
): Promise<string | null> {
  const found = await backend.detector.detect(image);
  if (found.length > 0) return found[0].rawValue;
  if (!allowInvert || backend.handlesInvertInternally) return null;
  const inverted = await backend.detector.detect(invert(image));
  if (inverted.length > 0) return inverted[0].rawValue;
  return null;
}

export async function decodeQR(
  image: ImageData,
  opts?: DecodeQROptions,
): Promise<string | null> {
  const allowInvert = opts?.allowInvert ?? true;
  const backend = await getDetector();
  try {
    return await runDetect(backend, image, allowInvert);
  } catch (err) {
    // If native BarcodeDetector fails at runtime, seamlessly fall back to local ZXing-WASM
    if (backend.isNative) {
      try {
        const fallback = await getPonyfillDetector();
        detectorPromise = Promise.resolve(fallback);
        return await runDetect(fallback, image, allowInvert);
      } catch (fallbackErr) {
        if (fallbackErr instanceof DecodeUnavailableError) throw fallbackErr;
        throw new DecodeUnavailableError("QR decoder failed during scan", { cause: fallbackErr });
      }
    }
    if (err instanceof DecodeUnavailableError) throw err;
    throw new DecodeUnavailableError("QR decoder failed during scan", { cause: err });
  }
}
