import { describe, it, expect, afterEach, vi } from "vitest";
import {
  computeDecodeDimensions,
  decodeQR,
  decodeQRFromImage,
  DecodeUnavailableError,
  ImageLoadError,
  MAX_DECODE_DIMENSION,
  resetDecoderCache,
} from "./decode";
import { createMatrix } from "./qr";
import { matrixToImageData } from "../test/raster";

describe("decode.ts", () => {
  afterEach(() => {
    delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
    resetDecoderCache();
    vi.restoreAllMocks();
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

  it("decodes an inverted light-on-dark QR code via luminance inversion retry", async () => {
    const payload = "WIFI:T:WPA;S:Studio-Guest;P:printpress2026;;";
    const normal = matrixToImageData(createMatrix(payload, "M"));
    const invertedData = new Uint8ClampedArray(normal.data.length);
    for (let i = 0; i < normal.data.length; i += 4) {
      invertedData[i] = 255 - normal.data[i];
      invertedData[i + 1] = 255 - normal.data[i + 1];
      invertedData[i + 2] = 255 - normal.data[i + 2];
      invertedData[i + 3] = 255;
    }
    const inverted = new ImageData(invertedData, normal.width, normal.height);
    const result = await decodeQR(inverted);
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

  describe("computeDecodeDimensions", () => {
    it("downscales oversized images so the longest edge does not exceed 2048px", () => {
      expect(computeDecodeDimensions(4096, 2048)).toEqual({
        width: MAX_DECODE_DIMENSION,
        height: 1024,
      });
      expect(computeDecodeDimensions(3000, 4000)).toEqual({
        width: 1536,
        height: MAX_DECODE_DIMENSION,
      });
    });

    it("keeps normal images unchanged and upscales tiny SVGs when minDim is provided", () => {
      expect(computeDecodeDimensions(640, 480)).toEqual({ width: 640, height: 480 });
      expect(computeDecodeDimensions(29, 29, { maxDim: 2016, minDim: 512 })).toEqual({
        width: 512,
        height: 512,
      });
    });

    it("returns zero dimensions for invalid inputs", () => {
      expect(computeDecodeDimensions(0, 100)).toEqual({ width: 0, height: 0 });
      expect(computeDecodeDimensions(-10, 100)).toEqual({ width: 0, height: 0 });
    });
  });

  describe("decodeQRFromImage", () => {
    it("composites onto a white canvas, caps canvas size at 2048px, and decodes via decodeQR", async () => {
      const payload = "https://stitchcode.run/imported";
      const realImageData = matrixToImageData(createMatrix(payload, "M"));

      const fillRect = vi.fn();
      const drawImage = vi.fn();
      const getImageData = vi.fn(() => realImageData);
      const mockCtx = {
        fillStyle: "",
        imageSmoothingEnabled: true,
        fillRect,
        drawImage,
        getImageData,
      };
      const fakeCanvas = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => mockCtx),
      };
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
        if (tag === "canvas") return fakeCanvas as unknown as HTMLCanvasElement;
        return origCreateElement(tag);
      }) as typeof document.createElement);

      const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-qr");
      const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

      const OrigImage = globalThis.Image;
      globalThis.Image = class MockImage {
        naturalWidth = 4000;
        naturalHeight = 4000;
        width = 4000;
        height = 4000;
        onload: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      } as unknown as typeof Image;

      try {
        const blob = new Blob(["fake-png"], { type: "image/png" });
        const decoded = await decodeQRFromImage(blob);
        expect(decoded).toBe(payload);
        expect(mockCtx.fillStyle).toBe("#ffffff");
        expect(fillRect).toHaveBeenCalledWith(0, 0, fakeCanvas.width, fakeCanvas.height);
        expect(fakeCanvas.width).toBeLessThanOrEqual(MAX_DECODE_DIMENSION);
        expect(fakeCanvas.height).toBeLessThanOrEqual(MAX_DECODE_DIMENSION);
        expect(createObjectURL).toHaveBeenCalledTimes(1);
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:test-qr");
      } finally {
        globalThis.Image = OrigImage;
      }
    });

    it("sanitizes SVG blobs before creating object URLs and throws ImageLoadError on empty SVG", async () => {
      const emptySvg = new File(["<script>alert(1)</script>"], "bad.svg", {
        type: "image/svg+xml",
      });
      await expect(decodeQRFromImage(emptySvg)).rejects.toBeInstanceOf(ImageLoadError);
    });
  });
});
