import { describe, it, expect, afterEach, vi } from "vitest";
import { BarcodeDetector as PonyfillBarcodeDetector } from "barcode-detector/ponyfill";
import { decodeQR, DecodeUnavailableError, resetDecoderCache } from "./decode";
import { createMatrix } from "./qr";
import { matrixToImageData } from "../test/raster";

describe("decode.ts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
    resetDecoderCache();
  });

  it("should return null for empty/blank image data", async () => {
    const width = 100;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);
    const imageData = new ImageData(data, width, height);

    const result = await decodeQR(imageData);
    expect(result).toBeNull();
  });

  it("decodes a real QR code offline without network access", async () => {
    const payload = "https://stitchcode.run";
    const image = matrixToImageData(createMatrix(payload, "M"));
    const result = await decodeQR(image);
    expect(result).toBe(payload);
  });

  it("runs ponyfill detect() only once on unreadable pixels (skips redundant invert pass)", async () => {
    const detectSpy = vi.spyOn(PonyfillBarcodeDetector.prototype, "detect");
    const blank = new ImageData(new Uint8ClampedArray(100 * 100 * 4), 100, 100);

    const result = await decodeQR(blank);
    expect(result).toBeNull();
    expect(detectSpy).toHaveBeenCalledTimes(1);
  });

  it("decodes an inverted (light-on-dark) QR code on pass 1 with the ponyfill", async () => {
    const detectSpy = vi.spyOn(PonyfillBarcodeDetector.prototype, "detect");
    const payload = "https://stitchcode.run/inverted-pass-1";
    const image = matrixToImageData(createMatrix(payload, "M"), {
      fg: [247, 244, 232],
      bg: [26, 26, 24],
    });

    const result = await decodeQR(image);
    expect(result).toBe(payload);
    expect(detectSpy).toHaveBeenCalledTimes(1);
  });

  it("retries with inverted pixels when using a native BarcodeDetector", async () => {
    const seen: ImageData[] = [];
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class MockNativeDetector {
      async detect(source: ImageData): Promise<Array<{ rawValue: string }>> {
        seen.push(source);
        if (seen.length === 1) return [];
        return [{ rawValue: "https://stitchcode.run/native-inverted" }];
      }
    };
    resetDecoderCache();

    const raw = new Uint8ClampedArray([10, 20, 30, 200, 250, 240, 230, 128]);
    const image = new ImageData(raw, 2, 1);

    const result = await decodeQR(image);
    expect(result).toBe("https://stitchcode.run/native-inverted");
    expect(seen).toHaveLength(2);
    expect(Array.from(seen[1].data)).toEqual([245, 235, 225, 200, 5, 15, 25, 128]);
  });

  it("returns null after retrying with inverted pixels when native BarcodeDetector finds nothing", async () => {
    const detectMock = vi.fn().mockResolvedValue([]);
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class MockNativeDetector {
      detect = detectMock;
    };
    resetDecoderCache();

    const image = new ImageData(new Uint8ClampedArray(16), 2, 2);
    const result = await decodeQR(image);
    expect(result).toBeNull();
    expect(detectMock).toHaveBeenCalledTimes(2);
  });

  it("falls back to local ZXing-WASM when native BarcodeDetector does not list qr_code or throws at runtime", async () => {
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class UnsupportedNative {
      static async getSupportedFormats() {
        return ["ean_13"];
      }
      async detect(): Promise<never> {
        throw new Error("should not be called");
      }
    };
    resetDecoderCache();

    const payload = "https://stitchcode.run/fallback-from-unsupported-native";
    const image = matrixToImageData(createMatrix(payload, "M"));
    expect(await decodeQR(image)).toBe(payload);

    // Also fall back if native BarcodeDetector throws during detect()
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class ThrowingNative {
      async detect(): Promise<never> {
        throw new Error("native GPU backend crashed");
      }
    };
    resetDecoderCache();
    expect(await decodeQR(image)).toBe(payload);
  });

  it("throws DecodeUnavailableError when the decoder backend fails to initialize", async () => {
    const detectSpy = vi
      .spyOn(PonyfillBarcodeDetector.prototype, "detect")
      .mockRejectedValue(new Error("WASM blocked by CSP"));
    resetDecoderCache();

    try {
      const image = matrixToImageData(createMatrix("https://stitchcode.run", "M"));
      await expect(decodeQR(image)).rejects.toBeInstanceOf(DecodeUnavailableError);
    } finally {
      detectSpy.mockRestore();
    }
  });
});
