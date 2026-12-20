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

/** Maximum edge length (px) when rasterizing uploaded/pasted images for decoding. */
export const MAX_DECODE_DIMENSION = 2048;

/** Minimum target edge length (px) when rasterizing tiny SVG viewBoxes so 1px-per-module SVGs decode cleanly. */
const MIN_SVG_DECODE_DIMENSION = 512;

/** White quiet-zone padding (px) added around imported images when canvas space allows. */
const DECODE_PADDING_PX = 16;

/** Thrown when the decoder backend cannot initialize or run (e.g. WASM blocked
 *  by CSP) — distinct from returning `null` (which means the decoder ran cleanly
 *  and found no readable QR code). */
export class DecodeUnavailableError extends Error {
  constructor(message = "QR decoder backend is unavailable", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DecodeUnavailableError";
  }
}

/** Thrown when an uploaded or pasted blob cannot be decoded as an image. */
export class ImageLoadError extends Error {
  constructor(message = "Could not load image file", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ImageLoadError";
  }
}

let detectorPromise: Promise<BarcodeDetectorLike> | null = null;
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

function getDetector(): Promise<BarcodeDetectorLike> {
  detectorPromise ??= (async () => {
    const native = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (native) return new native({ formats: ["qr_code"] });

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

    return new BarcodeDetector({ formats: ["qr_code"] });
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
  const detector = await getDetector();
  try {
    const found = await detector.detect(image);
    if (found.length > 0) return found[0].rawValue;
    const inverted = await detector.detect(invert(image));
    if (inverted.length > 0) return inverted[0].rawValue;
    return null;
  } catch (err) {
    if (err instanceof DecodeUnavailableError) throw err;
    throw new DecodeUnavailableError("QR decoder failed during scan", { cause: err });
  }
}

/**
 * Computes rasterization dimensions for an imported QR image:
 * - Downscales oversized images whose longest edge exceeds `maxDim` (default 2048px)
 *   to prevent UI stalls or memory spikes on high-resolution photos.
 * - Optionally upscales tiny vector images (e.g. SVGs with a small viewBox) up to
 *   `minDim` so 1px-per-module QR SVGs decode reliably.
 */
export function computeDecodeDimensions(
  width: number,
  height: number,
  options?: { maxDim?: number; minDim?: number },
): { width: number; height: number } {
  const maxDim = options?.maxDim ?? MAX_DECODE_DIMENSION;
  const minDim = options?.minDim ?? 0;
  const safeW = Number.isFinite(width) && width > 0 ? width : 0;
  const safeH = Number.isFinite(height) && height > 0 ? height : 0;
  if (safeW === 0 || safeH === 0) return { width: 0, height: 0 };

  const longest = Math.max(safeW, safeH);
  let scale = 1;
  if (longest > maxDim) {
    scale = maxDim / longest;
  } else if (minDim > 0 && longest < minDim) {
    scale = minDim / longest;
  }

  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

function isSvgBlob(blob: Blob): boolean {
  if (/svg/i.test(blob.type)) return true;
  if ("name" in blob && typeof (blob as File).name === "string") {
    return /\.svg$/i.test((blob as File).name);
  }
  return false;
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      URL.revokeObjectURL(url);
    };
    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = (err) => {
      cleanup();
      reject(new ImageLoadError("Could not load image file", { cause: err }));
    };
    img.src = url;
  });
}

/**
 * Decodes a QR code from an uploaded or pasted image blob (PNG, JPEG, WebP, GIF, or SVG)
 * entirely offline. Composites onto a solid white canvas background (for transparent PNG/SVG
 * codes), caps the longest edge at 2048px, and delegates to `decodeQR` (including inverted
 * polarity retry).
 */
export async function decodeQRFromImage(source: Blob): Promise<string | null> {
  const svg = isSvgBlob(source);
  let imageBlob = source;

  if (svg) {
    const rawSvg = await source.text();
    const { sanitizeSvg } = await import("./sanitizeSvg");
    const sanitized = sanitizeSvg(rawSvg);
    if (!sanitized.trim()) {
      throw new ImageLoadError("SVG file is empty or invalid");
    }
    imageBlob = new Blob([sanitized], { type: "image/svg+xml;charset=utf-8" });
  }

  const img = await loadImageFromBlob(imageBlob);
  const srcWidth = img.naturalWidth || img.width || (svg ? MIN_SVG_DECODE_DIMENSION : 0);
  const srcHeight = img.naturalHeight || img.height || (svg ? MIN_SVG_DECODE_DIMENSION : 0);
  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new ImageLoadError("Image has invalid dimensions");
  }

  const maxDrawDim = MAX_DECODE_DIMENSION - DECODE_PADDING_PX * 2;
  const { width: drawW, height: drawH } = computeDecodeDimensions(srcWidth, srcHeight, {
    maxDim: maxDrawDim,
    minDim: svg ? MIN_SVG_DECODE_DIMENSION : 0,
  });
  if (drawW <= 0 || drawH <= 0) {
    throw new ImageLoadError("Image has invalid dimensions");
  }

  const canvas = document.createElement("canvas");
  canvas.width = drawW + DECODE_PADDING_PX * 2;
  canvas.height = drawH + DECODE_PADDING_PX * 2;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new DecodeUnavailableError("Canvas 2D context is unavailable");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = drawW < srcWidth || drawH < srcHeight;
  ctx.drawImage(img, DECODE_PADDING_PX, DECODE_PADDING_PX, drawW, drawH);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeQR(imageData);
}
