import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as qr from "./qr";
import * as decodeMod from "./decode";
import { maxSafeInlayN } from "./qrSafety";
import {
  DEFAULT_STYLE,
  LOGO_STYLE_DEFAULTS,
  STYLE_COALESCE_MS,
  STYLE_HISTORY_MAX,
  createStyleHistory,
  exportMargin,
  isDefaultStyle,
  logoResolution,
  rasterizeLogoGrid,
  renderStyledSVG,
  resolveLogoRegion,
  styleHistoryReducer,
  stylesEqual,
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
    renderCanvas: vi.fn((m: qr.QRMatrix, o: qr.QRRenderOptions, px: number) =>
      orig.renderCanvas(m, o, px),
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
    });
  });

  describe("renderStyledSVG", () => {
    it("renders SVG without a logo and forwards margin and bgOverride", async () => {
      const style: StyleState = {
        ...DEFAULT_STYLE,
        logo: null,
        margin: 2,
      };
      const svg = await renderStyledSVG("https://stitchcode.run", style, 96, "transparent");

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

    it("rasterises a stitch logo with res 3 and preserves style.bg when bgOverride is transparent", async () => {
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
      const expectedN = qr.logoRegionModules(expectedMatrix.size, 0.5);

      const svg = await renderStyledSVG("https://stitchcode.run", style, 420, "transparent");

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
      expect(opts.bg).toBe("transparent");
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
    it("returns unclamped region with res 3 in stitch mode", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "stitch", 0.9, "H");
      const expectedN = qr.logoRegionModules(matrix.size, 0.9);

      expect(region).toEqual({
        n: expectedN,
        unclampedN: expectedN,
        clamped: false,
        res: 3,
      });
    });

    it("clamps inlay region to maxSafeInlayN when scale exceeds RS budget", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "inlay", 0.9, "H");
      const unclampedN = qr.logoRegionModules(matrix.size, 0.9);
      const safeN = qr.logoRegionModules(matrix.size, 0.9, maxSafeInlayN(matrix, "H"));

      expect(region.unclampedN).toBe(unclampedN);
      expect(region.n).toBe(safeN);
      expect(region.clamped).toBe(true);
      expect(region.res).toBe(1);
    });

    it("reports clamped=false when inlay scale fits within maxSafeInlayN", () => {
      const matrix = qr.createMatrix("https://stitchcode.run/catalogue?batch=2026", "H");
      const region = resolveLogoRegion(matrix, "inlay", 0.15, "H");

      expect(region.n).toBe(region.unclampedN);
      expect(region.clamped).toBe(false);
      expect(region.res).toBe(1);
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
        { ...DEFAULT_STYLE, margin: 6 },
        null,
        0,
        "#eeeeee",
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
      expect(qr.renderCanvas).toHaveBeenCalledWith(matrix, opts, 512);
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
      const fakeCanvas = {
        width: 512,
        height: 512,
        getContext: () => null,
      } as unknown as HTMLCanvasElement;
      vi.mocked(qr.renderCanvas).mockResolvedValueOnce(fakeCanvas);
      const decodeSpy = vi.spyOn(decodeMod, "decodeQR");

      const result = await verifyQRCanvasDecode(matrix, opts, payload, {
        px: 512,
        fallbackBg: "#ffffff",
      });

      expect(result).toEqual({ status: "error" });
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

  describe("LOGO_STYLE_DEFAULTS, stylesEqual, and isDefaultStyle", () => {
    it("matches DEFAULT_STYLE for all 7 logo adjustment fields", () => {
      expect(LOGO_STYLE_DEFAULTS).toEqual({
        logoMode: DEFAULT_STYLE.logoMode,
        logoScale: DEFAULT_STYLE.logoScale,
        logoThreshold: DEFAULT_STYLE.logoThreshold,
        logoBrightness: DEFAULT_STYLE.logoBrightness,
        logoContrast: DEFAULT_STYLE.logoContrast,
        logoFade: DEFAULT_STYLE.logoFade,
        logoEdge: DEFAULT_STYLE.logoEdge,
      });
    });

    it("returns true for DEFAULT_STYLE and false when any of the 21 fields differs", () => {
      expect(isDefaultStyle(DEFAULT_STYLE)).toBe(true);
      expect(isDefaultStyle({ ...DEFAULT_STYLE })).toBe(true);
      expect(stylesEqual(DEFAULT_STYLE, { ...DEFAULT_STYLE })).toBe(true);

      const mutations: Array<Partial<StyleState>> = [
        { ec: "H" },
        { margin: 6 },
        { fg: "#c22e12" },
        { bg: "#fff6f0" },
        { transparentBg: true },
        { dotStyle: "dots" },
        { cornerStyle: "rounded" },
        { logo: "data:image/png;base64,AA" },
        { logoMode: "inlay" },
        { logoScale: 0.5 },
        { logoThreshold: 0.7 },
        { logoBrightness: 1.8 },
        { logoContrast: 1.5 },
        { logoFade: 0.4 },
        { logoEdge: "crisp" },
        { frameStyle: "bottom" },
        { frameText: "ORDER NOW" },
        { dotGain: 0.05 },
        { pdfWidthMm: 80 },
        { pdfCropMarks: false },
        { exportPx: 2048 },
      ];

      expect(mutations).toHaveLength(Object.keys(DEFAULT_STYLE).length);
      for (const patch of mutations) {
        expect(isDefaultStyle({ ...DEFAULT_STYLE, ...patch })).toBe(false);
      }
    });
  });

  describe("styleHistoryReducer", () => {
    it("skips no-op pushes where no field changed", () => {
      const initial = createStyleHistory();
      const same = styleHistoryReducer(initial, {
        type: "push",
        next: (s) => ({ ...s }),
        now: 1000,
      });
      expect(same).toBe(initial);
      expect(same.past).toHaveLength(0);
    });

    it("supports push, undo, redo, and clears redo stack on new push", () => {
      let state = createStyleHistory();
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, fg: "#c22e12", bg: "#fff6f0" }),
        now: 1000,
      });
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, dotStyle: "dots" }),
        now: 2000,
      });
      expect(state.past).toHaveLength(2);
      expect(state.future).toHaveLength(0);

      state = styleHistoryReducer(state, { type: "undo" });
      expect(state.present.dotStyle).toBe("square");
      expect(state.present.fg).toBe("#c22e12");
      expect(state.past).toHaveLength(1);
      expect(state.future).toHaveLength(1);

      state = styleHistoryReducer(state, { type: "redo" });
      expect(state.present.dotStyle).toBe("dots");
      expect(state.past).toHaveLength(2);
      expect(state.future).toHaveLength(0);

      state = styleHistoryReducer(state, { type: "undo" });
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, cornerStyle: "rounded" }),
        now: 3000,
      });
      expect(state.future).toHaveLength(0);
      expect(state.present.cornerStyle).toBe("rounded");

      // Undo/redo on empty stacks are no-ops
      const empty = createStyleHistory();
      expect(styleHistoryReducer(empty, { type: "undo" })).toBe(empty);
      expect(styleHistoryReducer(empty, { type: "redo" })).toBe(empty);
    });

    it("caps past history at STYLE_HISTORY_MAX (50) entries", () => {
      let state = createStyleHistory();
      for (let i = 1; i <= STYLE_HISTORY_MAX + 15; i++) {
        state = styleHistoryReducer(state, {
          type: "push",
          next: (s) => ({ ...s, exportPx: 1000 + i }),
          now: i * (STYLE_COALESCE_MS + 50),
        });
      }
      expect(state.past).toHaveLength(STYLE_HISTORY_MAX);
      expect(state.present.exportPx).toBe(1000 + STYLE_HISTORY_MAX + 15);
      // Oldest retained snapshot is entry #15 (1015), not initial 1024
      expect(state.past[0].exportPx).toBe(1015);
    });

    it("coalesces rapid updates to the same field within 350ms into one undo step", () => {
      let state = createStyleHistory();
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, margin: 5 }),
        now: 1000,
      });
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, margin: 6 }),
        now: 1100,
      });
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, margin: 7 }),
        now: 1300,
      });
      expect(state.past).toHaveLength(1);
      expect(state.past[0].margin).toBe(DEFAULT_STYLE.margin);
      expect(state.present.margin).toBe(7);

      // After the 350ms window, another margin change creates a new undo step
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, margin: 8 }),
        now: 1300 + STYLE_COALESCE_MS + 1,
      });
      expect(state.past).toHaveLength(2);
      expect(state.past[1].margin).toBe(7);

      // A different field within 350ms also creates a new undo step
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, dotStyle: "rounded" }),
        now: 1300 + STYLE_COALESCE_MS + 50,
      });
      expect(state.past).toHaveLength(3);

      // Explicit coalesce: false always creates a new undo step
      state = styleHistoryReducer(state, {
        type: "push",
        next: (s) => ({ ...s, dotStyle: "dots" }),
        now: 1300 + STYLE_COALESCE_MS + 60,
        coalesce: false,
      });
      expect(state.past).toHaveLength(4);
    });

    it("makes reset undoable and skips reset when already at DEFAULT_STYLE", () => {
      const initial = createStyleHistory();
      expect(styleHistoryReducer(initial, { type: "reset" })).toBe(initial);

      let state = styleHistoryReducer(initial, {
        type: "push",
        next: (s) => ({ ...s, fg: "#c22e12", dotStyle: "dots", margin: 7 }),
        now: 1000,
      });
      state = styleHistoryReducer(state, { type: "reset" });
      expect(isDefaultStyle(state.present)).toBe(true);
      expect(state.past).toHaveLength(2);
      expect(state.future).toHaveLength(0);

      // Undoing reset restores the customized style
      state = styleHistoryReducer(state, { type: "undo" });
      expect(state.present.fg).toBe("#c22e12");
      expect(state.present.dotStyle).toBe("dots");
      expect(state.present.margin).toBe(7);
    });
  });
});
