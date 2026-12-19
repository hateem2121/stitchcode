import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderSVG,
  renderCanvas,
  logoToGrid,
  binarizeLogoRgba,
  clearLogoRasterCaches,
  buildDrawPlan,
  buildMergedRuns,
  computeFrameLayout,
  formatSvgNum,
  formatSvgCompact,
  layoutMetrics,
  SVG_HALFTONE_OVERLAP,
  type LogoEdge,
  type DotStyle,
  type CornerStyle,
  type QRRenderOptions,
} from "./qr";
import { DEFAULT_STYLE } from "./style";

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
      margin: 4,
      fg: "#1c1c1a",
      bg: "#ffffff",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "inlay",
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
        logoGrid,
        logoN,
        logoRes,
        logoMode: "stitch",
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

  describe("shared draw plan & SVG/Canvas parity", () => {
    type RecordedOp =
      | {
          kind: "rect";
          x: number;
          y: number;
          w: number;
          h: number;
          fill: string;
        }
      | {
          kind: "roundRect";
          x: number;
          y: number;
          w: number;
          h: number;
          rx: number;
          fill: string;
        }
      | {
          kind: "circle";
          cx: number;
          cy: number;
          r: number;
          fill: string;
        };

    const parseSvgOps = (svg: string): RecordedOp[] => {
      const ops: RecordedOp[] = [];
      const tagRe = /<(rect|circle|path)\s+([^>]+?)\/>/g;
      const num = "(-?\\d*\\.?\\d+)";
      const subCmdRe = new RegExp(
        `M${num} ${num}(?:` +
          `h${num}v${num}h-${num}z|` +
          `a${num} ${num} 0 1 0 ${num} 0a${num} ${num} 0 1 0 -${num} 0z|` +
          `h${num}a${num} ${num} 0 0 1 ${num} ${num}v${num}a${num} ${num} 0 0 1 -${num} ${num}h-${num}a${num} ${num} 0 0 1 -${num} -${num}v-${num}a${num} ${num} 0 0 1 ${num} -${num}z` +
          `)`,
        "g",
      );
      let match: RegExpExecArray | null;
      while ((match = tagRe.exec(svg)) !== null) {
        const [, tag, rawAttrs] = match;
        const attrs: Record<string, string> = {};
        const attrRe = /(\w+)="([^"]*)"/g;
        let a: RegExpExecArray | null;
        while ((a = attrRe.exec(rawAttrs)) !== null) {
          attrs[a[1]] = a[2];
        }
        if (tag === "circle") {
          ops.push({
            kind: "circle",
            cx: Number(attrs.cx),
            cy: Number(attrs.cy),
            r: Number(attrs.r),
            fill: attrs.fill,
          });
        } else if (tag === "rect") {
          if ("rx" in attrs) {
            ops.push({
              kind: "roundRect",
              x: Number(attrs.x ?? 0),
              y: Number(attrs.y ?? 0),
              w: Number(attrs.width),
              h: Number(attrs.height),
              rx: Number(attrs.rx),
              fill: attrs.fill,
            });
          } else {
            ops.push({
              kind: "rect",
              x: Number(attrs.x ?? 0),
              y: Number(attrs.y ?? 0),
              w: Number(attrs.width),
              h: Number(attrs.height),
              fill: attrs.fill,
            });
          }
        } else if (tag === "path" && attrs.d) {
          subCmdRe.lastIndex = 0;
          let sub: RegExpExecArray | null;
          while ((sub = subCmdRe.exec(attrs.d)) !== null) {
            const mx = Number(sub[1]);
            const my = Number(sub[2]);
            if (sub[3] !== undefined) {
              // Rectangle subpath: M x y h w v h h -w z
              ops.push({
                kind: "rect",
                x: mx,
                y: my,
                w: Number(sub[3]),
                h: Number(sub[4]),
                fill: attrs.fill,
              });
            } else if (sub[6] !== undefined) {
              // Circle subpath: M (cx-r) cy a r r 0 1 0 d 0 a r r 0 1 0 -d 0 z
              const r = Number(sub[6]);
              ops.push({
                kind: "circle",
                cx: mx + r,
                cy: my,
                r,
                fill: attrs.fill,
              });
            } else if (sub[12] !== undefined) {
              // Rounded rect subpath
              const sw = Number(sub[12]);
              const rx = Number(sub[13]);
              const sh = Number(sub[17]);
              ops.push({
                kind: "roundRect",
                x: mx - rx,
                y: my,
                w: sw + rx * 2,
                h: sh + rx * 2,
                rx,
                fill: attrs.fill,
              });
            }
          }
        }
      }
      return ops;
    };

    const recordCanvasOps = async (
      m: ReturnType<typeof createMatrix>,
      o: QRRenderOptions,
      px: number,
    ): Promise<RecordedOp[]> => {
      const ops: RecordedOp[] = [];
      let fillStyle = "#000000";
      let pendingArc: { cx: number; cy: number; r: number } | null = null;
      let pendingRoundRects: Array<{ x: number; y: number; w: number; h: number; r: number }> = [];

      const spyCtx = {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = v;
        },
        fillRect(x: number, y: number, w: number, h: number) {
          ops.push({ kind: "rect", x, y, w, h, fill: fillStyle });
        },
        beginPath() {
          pendingArc = null;
          pendingRoundRects = [];
        },
        arc(cx: number, cy: number, r: number) {
          pendingArc = { cx, cy, r };
        },
        roundRect(x: number, y: number, w: number, h: number, r: number) {
          pendingRoundRects.push({ x, y, w, h, r });
        },
        fill() {
          if (pendingArc) {
            ops.push({
              kind: "circle",
              cx: pendingArc.cx,
              cy: pendingArc.cy,
              r: pendingArc.r,
              fill: fillStyle,
            });
          } else if (pendingRoundRects.length > 0) {
            for (const { x, y, w, h, r } of pendingRoundRects) {
              const rad = Math.min(r, w / 2, h / 2);
              if (rad === 0) {
                ops.push({ kind: "rect", x, y, w, h, fill: fillStyle });
              } else {
                ops.push({ kind: "roundRect", x, y, w, h, rx: rad, fill: fillStyle });
              }
            }
          }
          pendingArc = null;
          pendingRoundRects = [];
        },
      };

      const spy = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue(spyCtx as unknown as CanvasRenderingContext2D);
      try {
        await renderCanvas(m, o, px);
      } finally {
        spy.mockRestore();
      }
      return ops;
    };

    const makeCheckerGrid = (side: number): Uint8Array => {
      const grid = new Uint8Array(side * side);
      for (let j = 0; j < side; j++) {
        for (let i = 0; i < side; i++) {
          grid[j * side + i] = (i + j) % 2;
        }
      }
      return grid;
    };

    const baseOpts: QRRenderOptions = {
      margin: 4,
      fg: "#1c1c1a",
      bg: "#f7f4e8",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "inlay",
    };

    const dotStyles: DotStyle[] = ["square", "rounded", "dots"];
    const cornerStyles: CornerStyle[] = ["square", "rounded"];
    const logoConfigs: Array<{
      name: string;
      patch: Partial<QRRenderOptions>;
    }> = [
      { name: "none", patch: { logoGrid: null, logoN: 0, logoRes: 1, logoMode: "inlay" } },
      {
        name: "inlay",
        patch: {
          logoMode: "inlay",
          logoN: 7,
          logoRes: 1,
          logoGrid: makeCheckerGrid(7),
        },
      },
      {
        name: "stitch",
        patch: {
          logoMode: "stitch",
          logoN: 7,
          logoRes: 3,
          logoGrid: makeCheckerGrid(7 * 3),
        },
      },
    ];

    const matrix = createMatrix("https://stitchcode.run/parity-check", "H");
    const px = 640;

    for (const dotStyle of dotStyles) {
      for (const cornerStyle of cornerStyles) {
        for (const logo of logoConfigs) {
          it(`maintains 1-to-1 SVG/Canvas draw-plan parity for dot=${dotStyle}, corner=${cornerStyle}, logo=${logo.name}`, async () => {
            const opts: QRRenderOptions = {
              ...baseOpts,
              dotStyle,
              cornerStyle,
              ...logo.patch,
            };
            const total = matrix.size + opts.margin * 2;
            const s = px / total;

            const svg = renderSVG(matrix, opts, px);
            const svgOps = parseSvgOps(svg);
            const canvasOps = await recordCanvasOps(matrix, opts, px);

            expect(canvasOps.length).toBe(svgOps.length);
            expect(svgOps.length).toBeGreaterThan(10);

            for (let idx = 0; idx < svgOps.length; idx++) {
              const sv = svgOps[idx];
              const cv = canvasOps[idx];
              expect(cv.kind).toBe(sv.kind);
              expect(cv.fill).toBe(sv.fill);

              if (sv.kind === "circle" && cv.kind === "circle") {
                expect(cv.cx / s).toBeCloseTo(sv.cx, 2);
                expect(cv.cy / s).toBeCloseTo(sv.cy, 2);
                expect(cv.r / s).toBeCloseTo(sv.r, 2);
              } else if (sv.kind === "roundRect" && cv.kind === "roundRect") {
                expect(cv.x / s).toBeCloseTo(sv.x, 2);
                expect(cv.y / s).toBeCloseTo(sv.y, 2);
                expect(cv.w / s).toBeCloseTo(sv.w, 2);
                expect(cv.h / s).toBeCloseTo(sv.h, 2);
                expect(cv.rx / s).toBeCloseTo(sv.rx, 2);
              } else if (sv.kind === "rect" && cv.kind === "rect") {
                expect(cv.x / s).toBeCloseTo(sv.x, 2);
                expect(cv.y / s).toBeCloseTo(sv.y, 2);

                if (idx === 0) {
                  // Stage 1: background fill — exact canvas px, no seam overlap
                  expect(sv.w).toBe(total);
                  expect(sv.h).toBe(total);
                  expect(cv.w).toBeCloseTo(px, 4);
                  expect(cv.h).toBeCloseTo(px, 4);
                } else if (sv.h < 0.5) {
                  // Stitch pass 1 halftone span: SVG adds 0.02 module overlap, Canvas adds 0.5px
                  const expectedModule = 1 / Math.max(1, Math.round(opts.logoRes));
                  expect(sv.h).toBeCloseTo(expectedModule + 0.02, 2);
                  expect(cv.w).toBeCloseTo((sv.w - 0.02) * s + 0.5, 1);
                  expect(cv.h).toBeCloseTo(expectedModule * s + 0.5, 4);
                } else if (sv.h < 0.9) {
                  // Stitch pass 2 square lattice dot (0.62×0.62): no seam overlap in either backend
                  expect(sv.w).toBeCloseTo(0.62, 2);
                  expect(sv.h).toBeCloseTo(0.62, 2);
                  expect(cv.w).toBeCloseTo(0.62 * s, 4);
                  expect(cv.h).toBeCloseTo(0.62 * s, 4);
                } else if (sv.h > 2) {
                  // Hollow even-odd square finder subpaths (7×7, 5×5, 3×3) — no seam overlap
                  expect(cv.w / s).toBeCloseTo(sv.w, 2);
                  expect(cv.h / s).toBeCloseTo(sv.h, 2);
                } else {
                  // Square module / functional / inlay horizontal run: SVG is len×1, Canvas adds 0.5px overlap
                  expect(sv.h).toBe(1);
                  expect(sv.w).toBeGreaterThanOrEqual(1);
                  expect(cv.w).toBeCloseTo(sv.w * s + 0.5, 4);
                  expect(cv.h).toBeCloseTo(s + 0.5, 4);
                }
              }
            }
          });
        }
      }
    }

    it("preserves exact finder pattern radii (2.3, 1.5, 1.05) for rounded corners and 0 for square", async () => {
      const roundedOpts: QRRenderOptions = { ...baseOpts, cornerStyle: "rounded" };
      const squareOpts: QRRenderOptions = { ...baseOpts, cornerStyle: "square" };

      const roundedOps = parseSvgOps(renderSVG(matrix, roundedOpts, px));
      const finderRounded = roundedOps.filter((op) => op.kind === "roundRect");
      expect(finderRounded).toHaveLength(9); // 3 finders × 3 concentric rings
      expect(finderRounded.map((op) => op.rx)).toEqual([
        2.3, 1.5, 1.05, 2.3, 1.5, 1.05, 2.3, 1.5, 1.05,
      ]);

      const squareOps = parseSvgOps(renderSVG(matrix, squareOpts, px));
      // Square finders are hollow even-odd 7×7, 5×5, 3×3 subpaths with rx=0
      const finderSquare = squareOps.filter(
        (op): op is Extract<RecordedOp, { kind: "rect" }> =>
          op.kind === "rect" && op.w === op.h && (op.w === 7 || op.w === 5 || op.w === 3),
      );
      expect(finderSquare).toHaveLength(9);
      expect(finderSquare.map((op) => op.w)).toEqual([7, 5, 3, 7, 5, 3, 7, 5, 3]);
    });

    it("skips light stitch lattice dots when bg is transparent in both SVG and Canvas", async () => {
      const opaqueStitch: QRRenderOptions = {
        ...baseOpts,
        dotStyle: "dots",
        logoMode: "stitch",
        logoN: 7,
        logoRes: 3,
        logoGrid: makeCheckerGrid(7 * 3),
        bg: "#ffffff",
      };
      const transparentStitch: QRRenderOptions = {
        ...opaqueStitch,
        bg: "transparent",
      };

      const opaqueSvgOps = parseSvgOps(renderSVG(matrix, opaqueStitch, px));
      const transparentSvgOps = parseSvgOps(renderSVG(matrix, transparentStitch, px));
      const transparentCanvasOps = await recordCanvasOps(matrix, transparentStitch, px);

      // Transparent stitch omits light data-module lattice dots (zero light circles, fewer total circles)
      const opaqueCircles = opaqueSvgOps.filter((op) => op.kind === "circle");
      const transparentCircles = transparentSvgOps.filter((op) => op.kind === "circle");
      expect(transparentCircles.length).toBeLessThan(opaqueCircles.length);
      expect(transparentCanvasOps.length).toBe(transparentSvgOps.length);

      const lightCircles = transparentSvgOps.filter(
        (op) => op.kind === "circle" && op.fill === "transparent",
      );
      expect(lightCircles).toHaveLength(0);
    });

    it("preserves SVG attribute escaping and crispEdges shape-rendering", () => {
      const escapedSvg = renderSVG(
        matrix,
        { ...baseOpts, dotStyle: "square", fg: '#000"<>', bg: "#fff&" },
        512,
      );
      expect(escapedSvg).toContain('shape-rendering="crispEdges"');
      expect(escapedSvg).toContain('fill="#000&quot;&lt;&gt;"');
      expect(escapedSvg).toContain('fill="#fff&amp;"');

      const roundedSvg = renderSVG(matrix, { ...baseOpts, dotStyle: "rounded" }, 512);
      expect(roundedSvg).not.toContain('shape-rendering="crispEdges"');
    });

    it("merges square modules and full-bleed stitch halftones into compact <path> elements", () => {
      const m = createMatrix("https://stitchcode.run/compact-svg-test", "H");
      const logoN = logoRegionModules(m.size, 1);
      const N = logoN * 3;
      const logoGrid = new Uint8Array(N * N);
      for (let i = 0; i < logoGrid.length; i++) logoGrid[i] = i % 2;

      const svg = renderSVG(
        m,
        {
          ...baseOpts,
          bg: "#ffffff",
          logoGrid,
          logoN,
          logoRes: 3,
          logoMode: "stitch",
        },
        512,
      );
      const rectCount = (svg.match(/<rect\b/g) ?? []).length;
      const pathCount = (svg.match(/<path\b/g) ?? []).length;
      expect(rectCount).toBeLessThan(20);
      expect(pathCount).toBeGreaterThanOrEqual(2);
      expect(svg).toContain('fill-rule="evenodd"');
    });

    it("renders hollow even-odd finder rings on transparent backgrounds with zero transparent fills", () => {
      const m = createMatrix("https://stitchcode.run", "M");
      const svg = renderSVG(m, { ...baseOpts, bg: "transparent" }, 512);
      expect(svg).toContain('fill-rule="evenodd"');
      expect(svg).not.toContain('fill="transparent"');
    });

    it("clears light data-module centers in transparent stitch mode", () => {
      const m = createMatrix("https://stitchcode.run", "H");
      const logoN = logoRegionModules(m.size, 0.5);
      const N = logoN * 3;
      // Worst-case all-dark logo on transparent bg
      const allDark = new Uint8Array(N * N).fill(1);
      const svg = renderSVG(
        m,
        {
          ...baseOpts,
          bg: "transparent",
          logoGrid: allDark,
          logoN,
          logoRes: 3,
          logoMode: "stitch",
        },
        512,
      );
      expect(svg).not.toContain('fill="transparent"');
      expect(svg).toContain('fill-rule="evenodd"');
    });

    it("applies ISO 15415:2024 dotGain inset to dark square modules", () => {
      const m = createMatrix("https://stitchcode.run", "M");
      const svg = renderSVG(m, { ...baseOpts, bg: "#ffffff", dotGain: 0.08 }, 512);
      // 1 - 0.08 = 0.92 module width/height
      expect(svg).toMatch(/h0?\.92v0?\.92/);
    });

    it("buildMergedRuns merges contiguous horizontal dark runs per row", () => {
      const grid = [
        [1, 1, 0, 1],
        [0, 1, 1, 1],
      ];
      const runs = buildMergedRuns(4, 2, (x, y) => grid[y][x] === 1);
      expect(runs).toEqual([
        { x: 0, y: 0, w: 2 },
        { x: 3, y: 0, w: 1 },
        { x: 1, y: 1, w: 3 },
      ]);
    });

    it("layoutMetrics keeps full quiet zone untouched around QR for bottom, top, and box frames", () => {
      const none = layoutMetrics(25, 4, "none");
      expect(none.totalW).toBe(33);
      expect(none.totalH).toBe(33);
      expect(none.qrOffsetX).toBe(4);
      expect(none.qrOffsetY).toBe(4);

      const bottom = layoutMetrics(25, 4, "bottom");
      expect(bottom.totalW).toBe(33);
      expect(bottom.totalH).toBeGreaterThan(33);
      expect(bottom.barY).toBeGreaterThanOrEqual(33); // strictly outside quiet zone

      const top = layoutMetrics(25, 4, "top");
      expect(top.qrOffsetY).toBeGreaterThanOrEqual(top.barH + 4);

      const box = layoutMetrics(25, 4, "box");
      expect(box.totalW).toBeGreaterThan(33);
      expect(box.totalH).toBeGreaterThan(box.totalW);
    });

    it("renders CTA frame outside quiet zone and escapes frameText XML", () => {
      const m = createMatrix("https://stitchcode.run", "M");
      const svg = renderSVG(
        m,
        { ...baseOpts, bg: "#ffffff", frameStyle: "bottom", frameText: 'SCAN <script>"1"</script>' },
        512,
      );
      expect(svg).toContain("&lt;script&gt;&quot;1&quot;&lt;/script&gt;");
      expect(svg).not.toContain("<script>");
      const vb = svg.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
      expect(Number(vb?.[2])).toBeGreaterThan(Number(vb?.[1]));
    });

    it("renders CTA frames on canvas via native roundRect for box, bottom, and top", async () => {
      const m = createMatrix("https://stitchcode.run", "M");
      for (const frameStyle of ["box", "bottom", "top"] as const) {
        const roundRectCalls: Array<[number, number, number, number, number]> = [];
        const fillRules: Array<string | undefined> = [];
        const spyCtx = {
          fillStyle: "#000000",
          font: "",
          textAlign: "center",
          textBaseline: "middle",
          fillRect() {},
          beginPath() {},
          arc() {},
          roundRect(x: number, y: number, w: number, h: number, r: number) {
            roundRectCalls.push([x, y, w, h, r]);
          },
          fill(rule?: string) {
            fillRules.push(rule);
          },
          fillText() {},
        };
        const spy = vi
          .spyOn(HTMLCanvasElement.prototype, "getContext")
          .mockReturnValue(spyCtx as unknown as CanvasRenderingContext2D);
        try {
          const canvas = await renderCanvas(
            m,
            { ...baseOpts, bg: "#ffffff", frameStyle, frameText: "SCAN ME" },
            512,
          );
          expect(canvas.width).toBe(512);
          expect(canvas.height).toBeGreaterThan(512);
        } finally {
          spy.mockRestore();
        }

        if (frameStyle === "box") {
          // 9 finder subpaths + 2 box frame subpaths (outer rounded + inner 0-radius cutout)
          const frameCalls = roundRectCalls.slice(-2);
          expect(frameCalls).toHaveLength(2);
          expect(frameCalls[0][4]).toBeGreaterThan(0);
          expect(frameCalls[1][4]).toBe(0);
          expect(fillRules[fillRules.length - 1]).toBe("evenodd");
        } else {
          const frameCall = roundRectCalls[roundRectCalls.length - 1];
          expect(frameCall[4]).toBeGreaterThan(0);
          expect(fillRules[fillRules.length - 1]).toBeUndefined();
        }
      }
    });

    it("merges legacy v1.3.0 style objects cleanly with DEFAULT_STYLE", () => {
      const legacy = {
        ec: "H" as const,
        margin: 4,
        fg: "#000000",
        bg: "#ffffff",
        dotStyle: "square" as const,
        cornerStyle: "square" as const,
        logo: null,
        logoMode: "stitch" as const,
        logoScale: 0.34,
        logoThreshold: 0.5,
        logoBrightness: 1.5,
        logoContrast: 1.2,
        logoFade: 0.25,
        logoEdge: "dither" as const,
        exportPx: 1024,
      };
      const merged = { ...DEFAULT_STYLE, ...legacy };
      expect(merged.transparentBg).toBe(false);
      expect(merged.frameStyle).toBe("none");
      expect(merged.dotGain).toBe(0);
      expect(merged.pdfWidthMm).toBe(50);
    });

    it("applies dotGain only to dark dots in Stitch dots mode (light lattice dots remain full radius)", () => {
      const m = createMatrix("https://stitchcode.run", "H");
      const logoN = logoRegionModules(m.size, 0.5);
      const grid = new Uint8Array(logoN * 3 * logoN * 3);
      const svg = renderSVG(
        m,
        {
          ...baseOpts,
          bg: "#ffffff",
          dotStyle: "dots",
          logoGrid: grid,
          logoN,
          logoRes: 3,
          logoMode: "stitch",
          dotGain: 0.1,
        },
        512,
      );
      // Light dots (<path ... fill="#ffffff"/>) must stay at r=.27; dark dots shrink to r=.22
      const lightPath = svg.match(/<path d="([^"]+)" fill="#ffffff"\/>/)?.[1] ?? "";
      expect(lightPath).toContain("a.27 .27");
      expect(lightPath).not.toContain("a.22 .22");
    });

    it("exports buildDrawPlan and SVG_HALFTONE_OVERLAP for shared SVG/Canvas/PDF geometry", () => {
      const m = createMatrix("https://stitchcode.run", "M");
      const plan = buildDrawPlan(m, { ...baseOpts, bg: "#ffffff" });
      expect(SVG_HALFTONE_OVERLAP).toBe(0.02);
      expect(plan.commands[0]).toMatchObject({ kind: "rect", seam: "background", fill: "#ffffff" });
      expect(plan.commands.filter((c) => c.kind === "evenOddFinder")).toHaveLength(3);

      const transparentPlan = buildDrawPlan(m, { ...baseOpts, bg: "transparent" });
      expect(transparentPlan.commands.some((c) => c.kind === "rect" && c.seam === "background")).toBe(false);
    });

    it("computeFrameLayout normalizes captions, computes shared geometry, and supports captionTransform", () => {
      const layoutNone = layoutMetrics(25, 4, "none");
      expect(computeFrameLayout({ ...baseOpts, frameStyle: "none" }, layoutNone)).toBeNull();

      const layoutBox = layoutMetrics(25, 4, "box");
      const frame = computeFrameLayout(
        { ...baseOpts, frameStyle: "box", frameText: "  SCAN ME!  " },
        layoutBox,
      );
      expect(frame).not.toBeNull();
      expect(frame!.style).toBe("box");
      expect(frame!.caption).toBe("SCAN ME!");
      expect(frame!.cornerRadius).toBe(Math.min(1.4, layoutBox.barH * 0.25));
      expect(frame!.outer).toEqual({ x: 0, y: 0, w: layoutBox.totalW, h: layoutBox.totalH });
      expect(frame!.cutout).toEqual({
        x: layoutBox.pad,
        y: layoutBox.pad,
        w: layoutBox.qrTotal,
        h: layoutBox.qrTotal,
      });
      expect(frame!.bar).toEqual({ x: 0, y: layoutBox.barY, w: layoutBox.totalW, h: layoutBox.barH });

      // captionTransform stripping everything falls back cleanly to "SCAN ME"
      const fallback = computeFrameLayout(
        { ...baseOpts, frameStyle: "bottom", frameText: "🧵🧵" },
        layoutMetrics(25, 4, "bottom"),
        () => "   ",
      );
      expect(fallback!.caption).toBe("SCAN ME");
    });

    it("formatSvgNum and formatSvgCompact match float toString/replace semantics on all edge values", () => {
      const refF = (n: number) => (Math.round(n * 1000) / 1000).toString();
      const refFc = (n: number) => refF(n).replace(/^0\./, ".");

      const edgeValues = [
        0,
        -0,
        0.0004,
        -0.0004,
        0.0005,
        -0.0005,
        0.001,
        0.01,
        0.1,
        0.353,
        0.5,
        0.62,
        0.999,
        0.9996,
        -0.001,
        -0.01,
        -0.1,
        -0.5,
        -0.999,
        1,
        -1,
        1.25,
        -1.25,
        42.3333333,
        511,
        511.999,
        511.9996,
        512,
        512.001,
        512.5,
        1024.375,
        -511.999,
        -512,
        -600.25,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
      ];

      for (const n of edgeValues) {
        expect(formatSvgNum(n)).toBe(refF(n));
        expect(formatSvgCompact(n)).toBe(refFc(n));
      }

      // Explicitly verify key invariants called out in the SVG path spec
      expect(formatSvgNum(-0)).toBe("0");
      expect(formatSvgCompact(-0)).toBe("0");
      expect(formatSvgCompact(0.5)).toBe(".5");
      expect(formatSvgCompact(-0.5)).toBe("-0.5");
      expect(formatSvgNum(512.25)).toBe("512.25");
      expect(formatSvgCompact(512.25)).toBe("512.25");

      // Exhaustively verify all 0.000..1.000 thousandths
      for (let k = 0; k <= 1000; k++) {
        const n = k / 1000;
        expect(formatSvgNum(n)).toBe(refF(n));
        expect(formatSvgCompact(n)).toBe(refFc(n));
        expect(formatSvgNum(-n)).toBe(refF(-n));
        expect(formatSvgCompact(-n)).toBe(refFc(-n));
      }
    });

    it("produces byte-identical renderSVG output to reference buildDrawPlan serialization across V6/V10 combinations", () => {
      const refF = (n: number) => (Math.round(n * 1000) / 1000).toString();
      const refFc = (n: number) => refF(n).replace(/^0\./, ".");
      const refEsc = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      const refRectD = (x: number, y: number, w: number, h: number) => {
        const sw = refFc(w);
        const sh = refFc(h);
        return `M${refF(x)} ${refF(y)}h${sw}v${sh}h-${sw}z`;
      };
      const refRoundRectD = (x: number, y: number, w: number, h: number, r: number) => {
        const rad = Math.min(r, w / 2, h / 2);
        if (rad <= 0) return refRectD(x, y, w, h);
        const rx = refFc(rad);
        const sw = refFc(w - rad * 2);
        const sh = refFc(h - rad * 2);
        return (
          `M${refF(x + rad)} ${refF(y)}` +
          `h${sw}a${rx} ${rx} 0 0 1 ${rx} ${rx}` +
          `v${sh}a${rx} ${rx} 0 0 1 -${rx} ${rx}` +
          `h-${sw}a${rx} ${rx} 0 0 1 -${rx} -${rx}` +
          `v-${sh}a${rx} ${rx} 0 0 1 ${rx} -${rx}z`
        );
      };

      const renderRefSVG = (m: ReturnType<typeof createMatrix>, o: QRRenderOptions, px: number) => {
        const plan = buildDrawPlan(m, o);
        const { layout } = plan;
        const crisp = o.dotStyle === "square" ? ` shape-rendering="crispEdges"` : "";
        const parts: string[] = [];
        let batchFill: string | null = null;
        let batchCmds: string[] = [];
        const flush = () => {
          if (batchCmds.length > 0 && batchFill !== null) {
            parts.push(`<path d="${batchCmds.join("")}" fill="${refEsc(batchFill)}"/>`);
            batchCmds = [];
            batchFill = null;
          }
        };
        for (const cmd of plan.commands) {
          if (cmd.kind === "rect" && cmd.seam === "background") {
            flush();
            parts.push(`<rect width="${refF(cmd.w)}" height="${refF(cmd.h)}" fill="${refEsc(cmd.fill)}"/>`);
            continue;
          }
          if (cmd.kind === "evenOddFinder") {
            flush();
            const g = cmd.gain / 2;
            const d =
              refRoundRectD(cmd.x + g, cmd.y + g, 7 - cmd.gain, 7 - cmd.gain, cmd.rOuter) +
              refRoundRectD(cmd.x + 1 - g, cmd.y + 1 - g, 5 + cmd.gain, 5 + cmd.gain, cmd.rInner) +
              refRoundRectD(cmd.x + 2 + g, cmd.y + 2 + g, 3 - cmd.gain, 3 - cmd.gain, cmd.rCore);
            parts.push(`<path d="${d}" fill="${refEsc(cmd.fill)}" fill-rule="evenodd"/>`);
            continue;
          }
          if (batchFill !== cmd.fill) {
            flush();
            batchFill = cmd.fill;
          }
          if (cmd.kind === "circle") {
            const r = refFc(cmd.r);
            const d = refFc(cmd.r * 2);
            batchCmds.push(`M${refF(cmd.cx - cmd.r)} ${refF(cmd.cy)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0 -${d} 0z`);
          } else if (cmd.kind === "roundRect") {
            batchCmds.push(refRoundRectD(cmd.x, cmd.y, cmd.w, cmd.h, cmd.rx));
          } else {
            const overlap = cmd.seam === "halftone" ? SVG_HALFTONE_OVERLAP : 0;
            batchCmds.push(refRectD(cmd.x, cmd.y, cmd.w + overlap, cmd.h + overlap));
          }
        }
        flush();
        const outH = Math.round((px * layout.totalH) / layout.totalW);
        return (
          `<svg xmlns="http://www.w3.org/2000/svg" ` +
          `viewBox="0 0 ${refF(layout.totalW)} ${refF(layout.totalH)}" width="${px}" height="${outH}"${crisp} role="img" aria-label="QR code">` +
          parts.join("") +
          `</svg>`
        );
      };

      // Locate V6 (41×41) and V10 (57×57) matrices at EC=H
      let v6: ReturnType<typeof createMatrix> | null = null;
      let v10: ReturnType<typeof createMatrix> | null = null;
      for (let len = 1; len <= 300 && (!v6 || !v10); len++) {
        const cand = createMatrix("https://stitchcode.run/" + "a".repeat(len), "H");
        if (!v6 && cand.version === 6) v6 = cand;
        if (!v10 && cand.version === 10) v10 = cand;
      }
      expect(v6?.size).toBe(41);
      expect(v10?.size).toBe(57);

      const gridV6 = makeCheckerGrid(25 * 3);
      const gridV10 = makeCheckerGrid(41 * 3);

      for (const [m, logoN, logoGrid] of [
        [v6!, 25, gridV6],
        [v10!, 41, gridV10],
      ] as const) {
        for (const dotStyle of dotStyles) {
          for (const bg of ["#f7f4e8", "transparent"] as const) {
            for (const dotGain of [0, 0.08] as const) {
              const opts: QRRenderOptions = {
                ...baseOpts,
                bg,
                dotStyle,
                cornerStyle: dotStyle === "square" ? "square" : "rounded",
                logoMode: "stitch",
                logoN,
                logoRes: 3,
                logoGrid,
                dotGain,
              };
              expect(renderSVG(m, opts, 560)).toBe(renderRefSVG(m, opts, 560));
            }
          }
        }
      }
    });
  });
});
