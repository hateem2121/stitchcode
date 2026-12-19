import { describe, it, expect, afterEach } from "vitest";
import { decodeQR, DecodeUnavailableError, resetDecoderCache } from "./decode";
import { createMatrix } from "./qr";
import { matrixToImageData } from "../test/raster";

describe("decode.ts", () => {
  afterEach(() => {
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

  it("throws DecodeUnavailableError when the decoder backend fails to initialize", async () => {
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class BrokenDetector {
      async detect(): Promise<never> {
        throw new Error("WASM blocked by CSP");
      }
    };
    resetDecoderCache();

    const image = matrixToImageData(createMatrix("https://stitchcode.run", "M"));
    await expect(decodeQR(image)).rejects.toBeInstanceOf(DecodeUnavailableError);
  });
});
