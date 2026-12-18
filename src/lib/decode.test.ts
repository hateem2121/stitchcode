import { describe, it, expect, vi, afterEach } from "vitest";
import { decodeQR } from "./decode";
import { createMatrix } from "./qr";
import { matrixToImageData } from "../test/raster";

describe("decode.ts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
  });

  it("should return null for empty/blank image data", async () => {
    const width = 100;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);
    const imageData = { data, width, height } as ImageData;

    const result = await decodeQR(imageData);
    expect(result).toBeNull();
  });

  it("propagates initialization errors and resets cached promise so retries recover", async () => {
    vi.resetModules();
    const { decodeQR: freshDecodeQR } = await import("./decode");

    const realFetch = globalThis.fetch;
    let blockWasm = true;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (blockWasm && url.includes("zxing_reader.wasm")) {
        return Promise.reject(new TypeError("Blocked WASM fetch"));
      }
      return realFetch(input, init);
    });

    const payload = "https://stitchcode.run/retry";
    const image = matrixToImageData(createMatrix(payload, "M"));

    await expect(freshDecodeQR(image)).rejects.toThrow();

    // Once unblocked, a subsequent call should not be stuck on the rejected promise.
    blockWasm = false;
    await expect(freshDecodeQR(image)).resolves.toBe(payload);
  });

  it("propagates runtime detect errors and recovers on the next attempt", async () => {
    vi.resetModules();
    const { decodeQR: freshDecodeQR } = await import("./decode");

    let shouldFail = true;
    const detectSpy = vi.fn(async () => {
      if (shouldFail) throw new Error("Simulated detector crash");
      return [{ rawValue: "recovered-payload" }];
    });

    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class MockBarcodeDetector {
      detect = detectSpy;
    };

    const blank = new ImageData(40, 40);
    await expect(freshDecodeQR(blank)).rejects.toThrow("Simulated detector crash");

    shouldFail = false;
    await expect(freshDecodeQR(blank)).resolves.toBe("recovered-payload");
    expect(detectSpy).toHaveBeenCalledTimes(2);
  });

  it("uses native BarcodeDetector fast path without fetching WASM", async () => {
    vi.resetModules();
    const { decodeQR: freshDecodeQR } = await import("./decode");

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = class NativeDetector {
      async detect() {
        return [{ rawValue: "native-fast-path" }];
      }
    };

    const result = await freshDecodeQR(new ImageData(40, 40));
    expect(result).toBe("native-fast-path");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
