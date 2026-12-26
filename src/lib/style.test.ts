import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as qr from "./qr";
import * as decodeMod from "./decode";
import { maxSafeInlayN } from "./qrSafety";
import { liveDecodePx } from "./useScanVerification";
import {
  DEFAULT_STYLE,
  exportMargin,
  logoResolution,
  rasterizeLogoGrid,
  renderStyledSVG,
  resolveLogoRegion,
  toExportRenderOptions,
  toRenderOptions,
  verifyQRCanvasDecode,
  type StyleState,
} from "./style";

vi.mock("./qr", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./qr")>();
  return {
    ...orig,
    logoToGrid: vi.fn(async (_logo: string, n: number, _t: number, _bg: string, _edge: qr.LogoEdge, opts?: Parameters<typeof qr.logoToGrid>[5]) => {
      const res = opts?.res ?? 1;
      const side = n * res;
      const grid = new Uint8Array(side * side);
      grid.fill(1, 0, Math.floor(grid.length / 2));
      return grid;
    }),
    renderCanvas: vi.fn(
      (m: qr.QRMatrix, o: qr.QRRenderOptions, px: number, opts?: qr.RenderCanvasOptions) =>
        orig.renderCanvas(m, o, px, opts),
    ),
    renderSVG: vi.fn((m: qr.QRMatrix, o: qr.QRRenderOptions, px?: number) =>
      orig.renderSVG(m, o, px),
    ),
  };
});

describe("style.ts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("logoResolution", () => {
    it("returns 3 for stitch mode and 1 for inlay mode", () => {
      expect(logoResolution("stitch")).toBe(3);
      expect(logoResolution("inlay")).toBe(1);
    });
  });

  describe("toRenderOptions", () => {
    it("maps logoRes consistently via logoResolution and forwards bgOverride and margin", () => {
      const grid = new Uint8Array(9);
      const stitchOpts = toRenderOptions(
        { ...DEFAULT_STYLE, logoMode: "stitch", margin: 2 },
        grid,
        3,
        "transparent",
      );
      expect(stitchOpts.logoRes).toBe(3);
      expect(stitchOpts.bg).toBe("transparent");
      expect(stitchOpts.margin).toBe(2);
      expect(stitchOpts.logoGrid).toBe(grid);
      expect(stitchOpts.logoN).toBe(3);
      expect(stitchOpts.logoMode).toBe("stitch");

      const inlayOpts = toRenderOptions(
        { ...DEFAULT_STYLE, logoMode: "inlay" },
        grid,
        3,
      );
      expect(inlayOpts.logoRes).toBe(1);
      expect(inlayOpts.bg).toBe(DEFAULT_STYLE.bg);
      expect(inlayOpts.logoMode).toBe("inlay");
      expect(inlayOpts.frameColor).toBeUndefined();
      expect(inlayOpts.frameTextColor).toBeUndefined();

      const framedOpts = toRenderOptions(
        {
          ...DEFAULT_STYLE,
          frameStyle: "bottom",
          frameText: "ORDER HERE",
          frameColor: "#e84a3c",
          frameTextColor: "#ffffff",
        },
        null,
        0,
      );
      expect(framedOpts.frameColor).toBe("#e84a3c");
      expect(framedOpts.frameTextColor).toBe("#ffffff");
    });
  });

  describe("renderStyledSVG", () => {
    it("renders SVG without a logo and forwards margin and transparentBg", async () => {
      const style: StyleState = {
        ...DEFAULT_STYLE,
        logo: null,
        margin: 2,
        transparentBg: true,
      };
      const svg = await renderStyledSVG("https://stitchcode.run", style, 96);

      expect(svg).toContain("<svg");
      expect(svg).toContain('width="96"');
      expect(qr.logoToGrid).not.toHaveBeenCalled();
      expect(qr.renderSVG).toHaveBeenCalledTimes(1);

      const [, opts, px] = vi.mocked(qr.renderSVG).mock.calls[0];
      expect(px).toBe(96);
      expect(opts.bg).toBe("transparent");
      expect(opts.margin).toBe(2);
      expect(opts.logoGrid).toBeNull();
      expect(opts.logoN).toBe(0);
      expect(opts.logoRes).toBe(3);
    });

    it("rasterises a stitch logo with res 3 and composites over style.bg", async () => {
      const style: StyleState = {
        ...DEFAULT_STYLE,
        ec: "H",
        logo: "data:image/png;base64,AAAA",
        logoMode: "stitch",
        logoScale: 0.5,
        logoBrightness: 1.6,
        logoFade: 0.15,
      };
      const expectedMatrix = qr.createMatrix("https://stitchcode.run", "H");
      const expectedN = qr.logoRegionModules(expectedMatrix.size, 0.5, undefined, true);

      const svg = await renderStyledSVG("https://stitchcode.run", style, 420);

      expect(svg).toContain("<svg");
      expect(qr.logoToGrid).toHaveBeenCalledWith(
        "data:image/png;base64,AAAA",
        expectedN,
        style.logoThreshold,
        "#ffffff",
        style.logoEdge,
        {
          res: 3,
          brightness: 1.6,
          contrast: style.logoContrast,
          fade: 0.15,
        },
      );

      const [, opts, px] = vi.mocked(qr.renderSVG).mock.calls[0];
      expect(px).toBe(420);
      expect(opts.bg).toBe("#ffffff");
      expect(opts.logoN).toBe(expectedN);
      expect(opts.logoRes).toBe(3);
      expect(opts.logoMode).toBe("stitch");
      expect(opts.logoGrid).toBeInstanceOf(Uint8Array);
      expect(opts.logoGrid?.length).toBe((expectedN * 3) ** 2);
    });

    it("rasterises an inlay logo with res 1 and maps logoRes via toRenderOptions", async () => {
      const style: StyleState = {
        ...DEFAULT_STYLE,
        logo: "data:image/png;base64,BBBB",
        logoMode: "inlay",
        logoScale: 0.3,
        margin: 2,
      };
      const expectedMatrix = qr.createMatrix("https://example.com", style.ec);
      const expectedN = qr.logoRegionModules(
        expectedMatrix.size,
        0.3,
        maxSafeInlayN(expectedMatrix, style.ec),
      );

      const svg = await renderStyledSVG("https://example.com", style, 96);

      expect(svg).toContain("<svg");
      expect(qr.logoToGrid).toHaveBeenCalledWith(
        "data:image/png;base64,BBBB",
        expectedN,
        style.logoThreshold,
        style.bg,
        style.logoEdge,
        {
          res: 1,
          brightness: style.logoBrightness,
          contrast: style.logoContrast,
          fade: style.logoFade,
        },
      );

      const [, opts, px] = vi.mocked(qr.renderSVG).mock.calls[0];
      expect(px).toBe(96);
      expect(opts.bg).toBe(style.bg);
      expect(opts.margin).toBe(2);
      expect(opts.logoN).toBe(expectedN);
      expect(opts.logoRes).toBe(1);
      expect(opts.logoMode).toBe("inlay");
      expect(opts.logoGrid?.length).toBe(expectedN ** 2);
    });
  });

  describe("resolveLogoRegion", () => {
    it("returns full-bleed unclamped region in stitch mode", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "stitch", 0.9, "H");
      const expectedN = qr.logoRegionModules(matrix.size, 0.9, undefined, true);

      expect(region).toEqual({
        n: expectedN,
        clamped: false,
      });
    });

    it("clamps inlay region to maxSafeInlayN when scale exceeds RS budget", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "inlay", 0.9, "H");
      const unclampedN = qr.logoRegionModules(matrix.size, 0.9);
      const safeN = qr.logoRegionModules(matrix.size, 0.9, maxSafeInlayN(matrix, "H"));

      expect(safeN).toBeLessThan(unclampedN);
      expect(region.n).toBe(safeN);
      expect(region.clamped).toBe(true);
    });

    it("reports clamped=false when inlay scale fits within maxSafeInlayN", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "inlay", 0.15, "H");
      const expectedN = qr.logoRegionModules(matrix.size, 0.15);

      expect(region.n).toBe(expectedN);
      expect(region.clamped).toBe(false);
    });
  });

  describe("rasterizeLogoGrid", () => {
    it("forwards mode resolution, opaque/transparent bg, and tone controls to logoToGrid", async () => {
      const grid = await rasterizeLogoGrid("data:image/png;base64,STITCH", 9, {
        mode: "stitch",
        threshold: 0.45,
        bg: "#f5f5f0",
        transparentBg: false,
        edge: "ordered",
        brightness: 1.3,
        contrast: 1.1,
        fade: 0.2,
      });

      expect(grid).toBeInstanceOf(Uint8Array);
      expect(grid.length).toBe((9 * 3) ** 2);
      expect(qr.logoToGrid).toHaveBeenCalledWith(
        "data:image/png;base64,STITCH",
        9,
        0.45,
        "#f5f5f0",
        "ordered",
        {
          res: 3,
          brightness: 1.3,
          contrast: 1.1,
          fade: 0.2,
        },
      );

      await rasterizeLogoGrid("data:image/png;base64,INLAY", 7, {
        mode: "inlay",
        threshold: 0.6,
        bg: "#ffffff",
        transparentBg: true,
        edge: "crisp",
        brightness: 1.0,
        contrast: 1.0,
        fade: 0,
      });

      expect(qr.logoToGrid).toHaveBeenLastCalledWith(
        "data:image/png;base64,INLAY",
        7,
        0.6,
        "transparent",
        "crisp",
        {
          res: 1,
          brightness: 1.0,
          contrast: 1.0,
          fade: 0,
        },
      );
    });
  });

  describe("exportMargin and toExportRenderOptions", () => {
    it("enforces the 4-module ISO 18004 floor while preserving larger margins", () => {
      expect(exportMargin(0)).toBe(4);
      expect(exportMargin(2)).toBe(4);
      expect(exportMargin(4)).toBe(4);
      expect(exportMargin(6)).toBe(6);
    });

    it("wraps toRenderOptions with the 4-module quiet-zone floor", () => {
      const grid = new Uint8Array(9);
      const lowMargin = toExportRenderOptions(
        { ...DEFAULT_STYLE, margin: 1, transparentBg: true },
        grid,
        3,
      );
      expect(lowMargin.margin).toBe(4);
      expect(lowMargin.bg).toBe("transparent");
      expect(lowMargin.logoGrid).toBe(grid);
      expect(lowMargin.logoN).toBe(3);

      const highMargin = toExportRenderOptions(
        { ...DEFAULT_STYLE, margin: 6, bg: "#eeeeee" },
        null,
        0,
      );
      expect(highMargin.margin).toBe(6);
      expect(highMargin.bg).toBe("#eeeeee");
    });
  });

  describe("verifyQRCanvasDecode", () => {
    const payload = "https://stitchcode.run/verify";

    it("returns pass with elapsed ms when decodeQR matches expected payload", async () => {
      const matrix = qr.createMatrix(payload, "M");
      const opts = toExportRenderOptions(DEFAULT_STYLE, null, 0);
      vi.spyOn(decodeMod, "decodeQR").mockResolvedValue(payload);

      const result = await verifyQRCanvasDecode(matrix, opts, payload, {
        px: 512,
        fallbackBg: "#ffffff",
      });

      expect(result.status).toBe("pass");
      if (result.status === "pass") {
        expect(result.ms).toBeGreaterThanOrEqual(1);
      }
      expect(qr.renderCanvas).toHaveBeenCalledWith(matrix, opts, 512, { willReadFrequently: true });
    });

    it("composites transparent background over fallbackBg without mutating caller options", async () => {
      const matrix = qr.createMatrix(payload, "M");
      const opts = toExportRenderOptions({ ...DEFAULT_STYLE, transparentBg: true }, null, 0);
      vi.spyOn(decodeMod, "decodeQR").mockResolvedValue(payload);

      const result = await verifyQRCanvasDecode(matrix, opts, payload, {
        px: 768,
        fallbackBg: "#bd8a52",
      });

      expect(result.status).toBe("pass");
      expect(opts.bg).toBe("transparent");
      expect(qr.renderCanvas).toHaveBeenCalledWith(
        matrix,
        expect.objectContaining({ bg: "#bd8a52" }),
        768,
        { willReadFrequently: true },
      );
    });

    it("returns fail when decodeQR returns null or a mismatched payload", async () => {
      const matrix = qr.createMatrix(payload, "M");
      const opts = toExportRenderOptions(DEFAULT_STYLE, null, 0);

      vi.spyOn(decodeMod, "decodeQR").mockResolvedValueOnce(null);
      expect(
        await verifyQRCanvasDecode(matrix, opts, payload, { px: 512, fallbackBg: "#ffffff" }),
      ).toEqual({ status: "fail" });

      vi.spyOn(decodeMod, "decodeQR").mockResolvedValueOnce("https://other.example");
      expect(
        await verifyQRCanvasDecode(matrix, opts, payload, { px: 512, fallbackBg: "#ffffff" }),
      ).toEqual({ status: "fail" });
    });

    it("returns error when canvas 2D context is unavailable", async () => {
      const matrix = qr.createMatrix(payload, "M");
      const opts = toExportRenderOptions(DEFAULT_STYLE, null, 0);
      const getContext = vi.fn(() => null);
      const fakeCanvas = {
        width: 512,
        height: 512,
        getContext,
      } as unknown as HTMLCanvasElement;
      vi.mocked(qr.renderCanvas).mockResolvedValueOnce(fakeCanvas);
      const decodeSpy = vi.spyOn(decodeMod, "decodeQR");

      const result = await verifyQRCanvasDecode(matrix, opts, payload, {
        px: 512,
        fallbackBg: "#ffffff",
      });

      expect(result).toEqual({ status: "error" });
      expect(getContext).toHaveBeenCalledWith("2d", { willReadFrequently: true });
      expect(decodeSpy).not.toHaveBeenCalled();
    });

    it("returns error when decodeQR throws DecodeUnavailableError or renderCanvas throws", async () => {
      const matrix = qr.createMatrix(payload, "M");
      const opts = toExportRenderOptions(DEFAULT_STYLE, null, 0);

      vi.spyOn(decodeMod, "decodeQR").mockRejectedValueOnce(
        new decodeMod.DecodeUnavailableError("offline wasm missing"),
      );
      expect(
        await verifyQRCanvasDecode(matrix, opts, payload, { px: 512, fallbackBg: "#ffffff" }),
      ).toEqual({ status: "error" });

      vi.mocked(qr.renderCanvas).mockRejectedValueOnce(new Error("canvas init failed"));
      expect(
        await verifyQRCanvasDecode(matrix, opts, payload, { px: 512, fallbackBg: "#ffffff" }),
      ).toEqual({ status: "error" });
    });
  });

  describe("liveDecodePx", () => {
    it("scales decode canvas across V1, V3, V10, V20, and V40 within the [320, 768] px range", () => {
      // V1 (21x21) and V3 (29x29) clamp to the 320 px floor
      expect(liveDecodePx(21, 4)).toBe(320);
      expect(liveDecodePx(29, 4)).toBe(320);
      // V10 (57x57): (57 + 2 * 4) * 5 = 325
      expect(liveDecodePx(57, 4)).toBe(325);
      // V20 (97x97): (97 + 2 * 4) * 5 = 525
      expect(liveDecodePx(97, 4)).toBe(525);
      // V40 (177x177): (177 + 2 * 4) * 5 = 925 -> clamped to 768
      expect(liveDecodePx(177, 4)).toBe(768);
    });

    it("enforces the 4-module quiet-zone floor via exportMargin and scales for larger margins", () => {
      // Margins below 4 use exportMargin(m) === 4
      expect(liveDecodePx(57, 0)).toBe(325);
      expect(liveDecodePx(57, 2)).toBe(325);
      // Larger margins increase total module count: (57 + 2 * 6) * 5 = 345
      expect(liveDecodePx(57, 6)).toBe(345);
      // Still capped at 768 for dense codes with wide margins
      expect(liveDecodePx(145, 8)).toBe(768);
    });
  });
});
