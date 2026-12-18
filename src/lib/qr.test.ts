import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderSVG,
  logoToGrid,
  binarizeLogoRgba,
  clearLogoRasterCaches,
  type LogoEdge,
  type QRRenderOptions,
} from "./qr";

describe("qr.ts", () => {
  describe("createMatrix", () => {
    it("should generate a valid QRMatrix for simple payload", () => {
      const matrix = createMatrix("https://RUN-APPAREL.github.io/stitchcode", "M");
      expect(matrix).toBeDefined();
      expect(matrix.version).toBeGreaterThanOrEqual(1);
      expect(matrix.size).toBeGreaterThanOrEqual(21); // Version 1 is 21x21
      expect(matrix.data.length).toBe(matrix.size * matrix.size);
      expect(typeof matrix.get).toBe("function");
    });

    it("should generate higher version matrix for longer payloads", () => {
      const shortMatrix = createMatrix("short", "L");
      const longMatrix = createMatrix("https://example.com/very/long/url/path/with/parameters?query=1234567890&data=abcdef", "L");
      expect(longMatrix.size).toBeGreaterThanOrEqual(shortMatrix.size);
    });
  });

  describe("logoRegionModules", () => {
    it("should compute odd module count centered in the code", () => {
      const size = 33;
      const n = logoRegionModules(size, 0.3);
      expect(n % 2).toBe(1); // Must be odd for symmetry
      expect(n).toBeGreaterThanOrEqual(5);
    });

    it("should keep safe distance from finder patterns", () => {
      const size = 33;
      const n = logoRegionModules(size, 0.9);
      expect(n).toBeLessThanOrEqual(size - 16 + 1);
    });
  });

  describe("luminance and contrastRatio", () => {
    it("should calculate luminance of black and white correctly", () => {
      const black = luminance("#000000");
      const white = luminance("#ffffff");
      expect(black).toBeCloseTo(0, 3);
      expect(white).toBeCloseTo(1, 3);
    });

    it("should calculate WCAG contrast ratio for pure black on pure white as 21:1", () => {
      const ratio = contrastRatio("#000000", "#ffffff");
      expect(ratio).toBeCloseTo(21, 1);
    });

    it("should calculate contrast ratio symmetrically", () => {
      const r1 = contrastRatio("#1c1c1a", "#f0eedf");
      const r2 = contrastRatio("#f0eedf", "#1c1c1a");
      expect(r1).toBeCloseTo(r2, 4);
      expect(r1).toBeGreaterThan(4.5); // Meets WCAG AA
    });
  });

  describe("renderSVG", () => {
    const renderOpts: QRRenderOptions = {
      ec: "M",
      margin: 4,
      fg: "#1c1c1a",
      bg: "#ffffff",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "inlay",
      logoScale: 0.3,
    };

    it("should render clean valid SVG without errors", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(m, renderOpts, 512);
      expect(svg).toContain("<svg");
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svg).toContain('viewBox="0 0');
      expect(svg).toContain("</svg>");
    });

    it("should support rounded dotStyle and rounded cornerStyle", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(
        m,
        { ...renderOpts, dotStyle: "rounded", cornerStyle: "rounded" },
        512,
      );
      expect(svg).toContain("<svg");
      expect(svg).toContain("</svg>");
    });

    it("should support dots style", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(
        m,
        { ...renderOpts, dotStyle: "dots", cornerStyle: "square" },
        512,
      );
      expect(svg).toContain("<svg");
      expect(svg).toContain("<path");
      expect(svg).toContain("a.44 .44");
    });

    it("emits fewer than 20 child elements and no transparent subpixels for V10 full-bleed stitched SVG", () => {
      // Payload sized to produce a Version 10 QR code at EC level Q
      const payload = "a".repeat(145);
      const m = createMatrix(payload, "Q");
      expect(m.version).toBe(10);

      const logoN = logoRegionModules(m.size, 1.0);
      const logoRes = 3;
      const N = logoN * logoRes;
      const logoGrid = new Uint8Array(N * N);
      for (let i = 0; i < logoGrid.length; i++) logoGrid[i] = i % 2;

      const stitchedOpts: QRRenderOptions = {
        ...renderOpts,
        ec: "Q",
        logoGrid,
        logoN,
        logoRes,
        logoMode: "stitch",
        logoScale: 1.0,
      };

      const opaqueSvg = renderSVG(m, stitchedOpts, 560);
      const opaqueChildren = opaqueSvg.match(/<(?!\/|svg\b)[a-zA-Z]+/g) ?? [];
      expect(opaqueChildren.length).toBeLessThan(20);
      expect(opaqueSvg).not.toContain('fill="transparent"');

      const transparentSvg = renderSVG(m, { ...stitchedOpts, bg: "transparent" }, 560);
      const transparentChildren = transparentSvg.match(/<(?!\/|svg\b)[a-zA-Z]+/g) ?? [];
      expect(transparentChildren.length).toBeLessThan(20);
      // No <path> element should ever be emitted with fill="transparent"
      expect(transparentSvg).not.toMatch(/<path\b[^>]*fill="transparent"/);
    });
  });

  describe("logoToGrid caching and binarization equivalence", () => {
    let imageDecodeCount = 0;
    let getImageDataCount = 0;
    let failNextImage = false;
    let origImage: typeof globalThis.Image;

    function syntheticRgba(src: string, N: number, bg: string): Uint8ClampedArray {
      const data = new Uint8ClampedArray(N * N * 4);
      let seed = 0;
      for (let i = 0; i < src.length; i++) seed = (seed * 31 + src.charCodeAt(i)) & 0xff;
      for (let i = 0; i < bg.length; i++) seed = (seed * 17 + bg.charCodeAt(i)) & 0xff;
      for (let i = 0; i < N * N; i++) {
        data[i * 4] = (i * 13 + seed) & 0xff;
        data[i * 4 + 1] = (i * 29 + seed * 3) & 0xff;
        data[i * 4 + 2] = (i * 47 + seed * 7) & 0xff;
        data[i * 4 + 3] = 255;
      }
      return data;
    }

    beforeEach(() => {
      clearLogoRasterCaches();
      imageDecodeCount = 0;
      getImageDataCount = 0;
      failNextImage = false;
      origImage = globalThis.Image;

      class MockImage {
        naturalWidth = 64;
        naturalHeight = 64;
        width = 64;
        height = 64;
        onload: (() => void) | null = null;
        onerror: ((err: unknown) => void) | null = null;
        private _src = "";
        get src() {
          return this._src;
        }
        set src(value: string) {
          this._src = value;
          imageDecodeCount++;
          queueMicrotask(() => {
            if (failNextImage) {
              failNextImage = false;
              this.onerror?.(new Error("transient load failure"));
            } else {
              this.onload?.();
            }
          });
        }
      }
      vi.stubGlobal("Image", MockImage);

      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
        if (tagName.toLowerCase() !== "canvas") return origCreateElement(tagName);
        let lastSrc = "";
        let lastBg = "#ffffff";
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            set fillStyle(v: string) {
              lastBg = v;
            },
            get fillStyle() {
              return lastBg;
            },
            imageSmoothingEnabled: true,
            imageSmoothingQuality: "high",
            fillRect: vi.fn(),
            drawImage: (img: { src?: string }) => {
              lastSrc = img.src ?? "";
            },
            getImageData: (_x: number, _y: number, w: number) => {
              getImageDataCount++;
              return { data: syntheticRgba(lastSrc, w, lastBg) };
            },
          }),
        };
        return canvas as unknown as HTMLCanvasElement;
      }) as typeof document.createElement);
    });

    afterEach(() => {
      clearLogoRasterCaches();
      vi.stubGlobal("Image", origImage);
      vi.restoreAllMocks();
    });

    it("reuses cached image and RGBA buffer when only tone or edge parameters change", async () => {
      const src = "data:image/png;base64,TONE_CACHE";

      const g1 = await logoToGrid(src, 7, 0.5, "#ffffff", "dither", {
        res: 3,
        brightness: 1,
        contrast: 1,
        fade: 0,
      });
      const g2 = await logoToGrid(src, 7, 0.65, "#ffffff", "ordered", {
        res: 3,
        brightness: 1.2,
        contrast: 0.9,
        fade: 0.2,
      });
      const g3 = await logoToGrid(src, 7, 0.4, "#ffffff", "crisp", {
        res: 3,
        brightness: 0.8,
        contrast: 1.3,
        fade: 0.5,
      });

      expect(imageDecodeCount).toBe(1);
      expect(getImageDataCount).toBe(1);
      expect(g1.length).toBe(21 * 21);
      expect(g2.length).toBe(21 * 21);
      expect(g3.length).toBe(21 * 21);
    });

    it("reuses cached HTMLImageElement when N or bg changes, and decodes fresh image when src changes", async () => {
      const srcA = "data:image/png;base64,IMG_A";
      const srcB = "data:image/png;base64,IMG_B";

      await logoToGrid(srcA, 7, 0.5, "#ffffff", "crisp", { res: 1 });
      expect(imageDecodeCount).toBe(1);
      expect(getImageDataCount).toBe(1);

      // Changing N (scale/res) reuses decoded image but re-reads RGBA
      await logoToGrid(srcA, 9, 0.5, "#ffffff", "crisp", { res: 1 });
      expect(imageDecodeCount).toBe(1);
      expect(getImageDataCount).toBe(2);

      // Changing bg reuses decoded image but re-reads RGBA
      await logoToGrid(srcA, 9, 0.5, "#f0eedf", "crisp", { res: 1 });
      expect(imageDecodeCount).toBe(1);
      expect(getImageDataCount).toBe(3);

      // Changing src decodes a fresh image and reads fresh RGBA
      const gA = await logoToGrid(srcA, 7, 0.5, "#ffffff", "crisp", { res: 1 });
      const gB = await logoToGrid(srcB, 7, 0.5, "#ffffff", "crisp", { res: 1 });
      expect(imageDecodeCount).toBe(2);
      expect(getImageDataCount).toBe(4);
      expect(gA).not.toEqual(gB);
    });

    it("evicts oldest entries once the 8-entry LRU limit is exceeded", async () => {
      // Fill 9 distinct sources (exceeds max 8 for both imageCache and rgbaCache)
      for (let i = 0; i < 9; i++) {
        await logoToGrid(`data:image/png;base64,LRU_${i}`, 5, 0.5, "#ffffff", "crisp");
      }
      expect(imageDecodeCount).toBe(9);
      expect(getImageDataCount).toBe(9);

      // Entry 8 is still cached → zero new decodes/readbacks
      await logoToGrid("data:image/png;base64,LRU_8", 5, 0.5, "#ffffff", "crisp");
      expect(imageDecodeCount).toBe(9);
      expect(getImageDataCount).toBe(9);

      // Entry 0 was evicted → triggers fresh decode and readback
      await logoToGrid("data:image/png;base64,LRU_0", 5, 0.5, "#ffffff", "crisp");
      expect(imageDecodeCount).toBe(10);
      expect(getImageDataCount).toBe(10);
    });

    it("evicts rejected image promises so transient load failures can retry", async () => {
      const src = "data:image/png;base64,FLAKY";
      failNextImage = true;
      await expect(logoToGrid(src, 5, 0.5, "#ffffff", "crisp")).rejects.toThrow(
        "transient load failure",
      );
      expect(imageDecodeCount).toBe(1);

      // Retry should succeed and decode again
      const grid = await logoToGrid(src, 5, 0.5, "#ffffff", "crisp");
      expect(imageDecodeCount).toBe(2);
      expect(grid.length).toBe(25);
    });

    it("produces bit-for-bit identical grids to the baseline algorithm across dither, ordered, and crisp modes without mutating cached RGBA", () => {
      const N = 21;
      const rgba = syntheticRgba("baseline-check", N, "#f0eedf");
      const snapshot = new Uint8ClampedArray(rgba);
      const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

      function baselineBinarize(
        data: Uint8ClampedArray,
        size: number,
        threshold: number,
        bg: string,
        edge: LogoEdge,
        brightness: number,
        contrast: number,
        fade: number,
      ): Uint8Array {
        const clampedFade = Math.min(0.95, Math.max(0, fade));
        const washTarget = bg === "transparent" ? 1 : luminance(bg);
        const lum = new Float32Array(size * size);
        for (let i = 0; i < size * size; i++) {
          let l =
            (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255;
          l = (l * brightness - 0.5) * contrast + 0.5;
          if (clampedFade > 0) l = l * (1 - clampedFade) + washTarget * clampedFade;
          lum[i] = l < 0 ? 0 : l > 1 ? 1 : l;
        }
        const grid = new Uint8Array(size * size);
        if (edge === "crisp") {
          for (let i = 0; i < size * size; i++) grid[i] = lum[i] < threshold ? 1 : 0;
          return grid;
        }
        if (edge === "ordered") {
          for (let j = 0; j < size; j++) {
            for (let i = 0; i < size; i++) {
              const t = (BAYER4[(j % 4) * 4 + (i % 4)] + 0.5) / 16;
              grid[j * size + i] = lum[j * size + i] < threshold + (t - 0.5) ? 1 : 0;
            }
          }
          return grid;
        }
        for (let j = 0; j < size; j++) {
          for (let i = 0; i < size; i++) {
            const idx = j * size + i;
            const old = lum[idx];
            const dark = old < threshold ? 1 : 0;
            grid[idx] = dark;
            const err = old - (dark ? 0 : 1);
            if (i + 1 < size) lum[idx + 1] += (err * 7) / 16;
            if (j + 1 < size) {
              if (i > 0) lum[idx + size - 1] += (err * 3) / 16;
              lum[idx + size] += (err * 5) / 16;
              if (i + 1 < size) lum[idx + size + 1] += err / 16;
            }
          }
        }
        return grid;
      }

      const modes: LogoEdge[] = ["dither", "ordered", "crisp"];
      for (const edge of modes) {
        const expected = baselineBinarize(rgba, N, 0.53, "#f0eedf", edge, 1.15, 1.25, 0.3);
        const actual = binarizeLogoRgba(rgba, N, 0.53, "#f0eedf", edge, {
          brightness: 1.15,
          contrast: 1.25,
          fade: 0.3,
        });
        expect(actual).toEqual(expected);
      }
      // Cached RGBA buffer must never be mutated in place
      expect(rgba).toEqual(snapshot);
    });
  });
});
