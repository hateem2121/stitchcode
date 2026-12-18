import { describe, it, expect, vi, beforeEach } from "vitest";
import * as qr from "./qr";
import {
  DEFAULT_STYLE,
  logoResolution,
  renderStyledSVG,
  toRenderOptions,
  type StyleState,
} from "./style";

vi.mock("./qr", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./qr")>();
  return {
    ...orig,
    logoToGrid: vi.fn(
      async (
        _logo: string,
        n: number,
        _t: number,
        _bg: string,
        _edge: qr.LogoEdge,
        opts?: qr.LogoRasterOptions,
      ) => {
        const res = opts?.res ?? 1;
        const side = n * res;
        const grid = new Uint8Array(side * side);
        grid.fill(1, 0, Math.floor(grid.length / 2));
        return grid;
      },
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
      const svg = await renderStyledSVG(
        "https://stitchcode.run",
        style,
        96,
        "transparent",
      );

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

      const svg = await renderStyledSVG(
        "https://stitchcode.run",
        style,
        420,
        "transparent",
      );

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
      expect(opts.logoScale).toBe(0.5);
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
      const expectedN = qr.logoRegionModules(expectedMatrix.size, 0.3);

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
});
