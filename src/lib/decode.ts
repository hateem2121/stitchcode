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

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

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
}

let detectorPromise: Promise<DetectorBackend> | null = null;
let wasmBinaryOverride: ArrayBuffer | null = null;

/** Reset the cached detector instance (used by tests and configuration hooks). */
export function resetDecoderCache(): void {
  detectorPromise = null;
}

/** Supply raw `zxing_reader.wasm` bytes directly (used in Node/Vitest where
 *  `fetch()` cannot read local filesystem asset URLs) and reset the cache. */
export function configureZXingBinary(binary: ArrayBuffer | null): void {
  wasmBinaryOverride = binary;
  detectorPromise = null;
}

function getDetector(): Promise<DetectorBackend> {
  detectorPromise ??= (async () => {
    const native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (native) {
      return {
        detector: new native({ formats: ["qr_code"] }),
        handlesInvertInternally: false,
      };
    }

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
    };
  })().catch((err) => {
    detectorPromise = null;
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

export async function decodeQR(image: ImageData): Promise<string | null> {
  const { detector, handlesInvertInternally } = await getDetector();
  try {
    const found = await detector.detect(image);
    if (found.length > 0) return found[0].rawValue;
    if (handlesInvertInternally) return null;
    const inverted = await detector.detect(invert(image));
    if (inverted.length > 0) return inverted[0].rawValue;
    return null;
  } catch (err) {
    if (err instanceof DecodeUnavailableError) throw err;
    throw new DecodeUnavailableError("QR decoder failed during scan", { cause: err });
  }
}
