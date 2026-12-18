/**
 * QR decoding for the "we scanned it for you" self-check.
 *
 * Uses the native BarcodeDetector API when the browser provides it and falls
 * back to the `barcode-detector` ponyfill (ZXing-C++ compiled to WASM) where
 * it doesn't (Firefox, Safari < 17 / disabled-by-default). The WASM payload
 * (~1 MB) is dynamically imported so it never sits on the critical path.
 *
 * If the code doesn't read at normal polarity, one inverted pass is tried —
 * some exports legitimately use a light-on-dark palette.
 */

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: ImageData): Promise<Array<DetectedBarcode>>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

let detectorPromise: Promise<BarcodeDetectorLike> | null = null;
let purgePonyfill: (() => void) | null = null;

function resetDetector(): void {
  detectorPromise = null;
  purgePonyfill?.();
}

function getDetector(): Promise<BarcodeDetectorLike> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (native) return new native({ formats: ["qr_code"] });
      const [{ BarcodeDetector, prepareZXingModule, purgeZXingModule }, { default: wasmUrl }] =
        await Promise.all([
          import("barcode-detector/ponyfill"),
          import("zxing-wasm/reader/zxing_reader.wasm?url"),
        ]);
      purgePonyfill = purgeZXingModule;
      await prepareZXingModule({
        overrides: {
          locateFile: (path: string, prefix: string) =>
            path.endsWith(".wasm") ? wasmUrl : prefix + path,
        },
        fireImmediately: true,
      });
      return new BarcodeDetector({ formats: ["qr_code"] });
    })().catch((err) => {
      resetDetector();
      throw err;
    });
  }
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

export async function decodeQR(
  image: Pick<ImageData, "data" | "width" | "height">,
): Promise<string | null> {
  const normalized =
    image instanceof ImageData
      ? image
      : new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  const detector = await getDetector();
  try {
    const found = await detector.detect(normalized);
    if (found.length > 0) return found[0].rawValue;
    const inverted = await detector.detect(invert(normalized));
    if (inverted.length > 0) return inverted[0].rawValue;
    return null;
  } catch (err) {
    resetDetector();
    throw err;
  }
}
