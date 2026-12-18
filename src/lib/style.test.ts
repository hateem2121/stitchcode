import { describe, it, expect, vi, beforeEach } from "vitest";
import * as qr from "./qr";
import {
  DEFAULT_STYLE,
  buildAutoFixPatch,
  logoResolution,
  renderStyledSVG,
  toRenderOptions,
  type StyleState,
} from "./style";

vi.mock("./qr", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./qr")>();
  return {
    ...orig,
    logoToGrid: vi.fn(async (_logo: string, n: number, _t: number, _bg: string, _edge: qr.LogoEdge, opts?: qr.LogoRasterOptions) => {
      const res = opts?.res ?? 1;
      const side = n * res;
      const grid = new Uint8Array(side * side);
      grid.fill(1, 0, Math.floor(grid.length / 2));
      return grid;
    }),
    renderSVG: vi.fn((m: qr.QRMatrix, o: qr.QRRenderOptions, px?: number) =>
      orig.renderSVG(m, o, px),
    ),
  };
});

const MOCK_LOGO = "data:image/png;base64,iVBORw0KGgo=";

function makeStyle(overrides: Partial<StyleState> = {}): StyleState {
  return { ...DEFAULT_STYLE, ...overrides };
}

describe("style.ts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("buildAutoFixPatch", () => {
    it("returns empty patch and changes when all settings are healthy", () => {
      const res = buildAutoFixPatch(makeStyle(), false, 0);
      expect(res.patch).toEqual({});
      expect(res.changes).toEqual([]);
    });

    it("skips all logo fields when style.logo is null even if decode fails or inlay mode is selected", () => {
      const style = makeStyle({
        logo: null,
        logoMode: "inlay",
        ec: "L",
        logoScale: 0.6,
        logoFade: 0.1,
        logoBrightness: 1.0,
        logoContrast: 1.0,
        margin: 2,
      });

      const res = buildAutoFixPatch(style, true, 0.35);
      expect(res.patch).toEqual({ margin: 4 });
      expect(res.changes).toEqual(["border"]);
      expect(res.patch.logoFade).toBeUndefined();
      expect(res.patch.logoBrightness).toBeUndefined();
      expect(res.patch.logoContrast).toBeUndefined();
      expect(res.patch.logoScale).toBeUndefined();
      expect(res.patch.ec).toBeUndefined();
    });

    it("returns empty patch when style.logo is null, decode fails, and border/colours are valid", () => {
      const res = buildAutoFixPatch(makeStyle({ logo: null }), true, 0);
      expect(res.patch).toEqual({});
      expect(res.changes).toEqual([]);
    });

    it("fixes only margin when border is too thin", () => {
      const res = buildAutoFixPatch(makeStyle({ margin: 1 }), false, 0);
      expect(res.patch).toEqual({ margin: 4 });
      expect(res.changes).toEqual(["border"]);
    });

    it("resets fg and bg when colours are inverted (light on dark)", () => {
      const res = buildAutoFixPatch(
        makeStyle({ fg: "#ffffff", bg: "#1c1c1a" }),
        false,
        0,
      );
      expect(res.patch).toEqual({ fg: "#1c1c1a", bg: "#ffffff" });
      expect(res.changes).toEqual(["colours"]);
    });

    it("resets fg and bg when contrast is below 4.5", () => {
      const res = buildAutoFixPatch(
        makeStyle({ fg: "#999999", bg: "#ffffff" }),
        false,
        0,
      );
      expect(res.patch).toEqual({ fg: "#1c1c1a", bg: "#ffffff" });
      expect(res.changes).toEqual(["colours"]);
    });

    it("leaves stitch-mode logo sliders untouched when only margin or colours fail while decode passes", () => {
      const style = makeStyle({
        logo: MOCK_LOGO,
        logoMode: "stitch",
        logoFade: 0.1,
        logoBrightness: 1.0,
        logoContrast: 1.0,
        margin: 2,
        fg: "#ffffff",
        bg: "#1c1c1a",
      });

      const res = buildAutoFixPatch(style, false, 0.3);
      expect(res.patch).toEqual({ margin: 4, fg: "#1c1c1a", bg: "#ffffff" });
      expect(res.changes).toEqual(["border", "colours"]);
    });

    it("fixes inlay ec and logoScale when inlay check fails without touching tone sliders if decode passes", () => {
      const style = makeStyle({
        logo: MOCK_LOGO,
        logoMode: "inlay",
        ec: "Q",
        logoScale: 0.5,
        logoFade: 0.1,
        logoBrightness: 1.0,
        logoContrast: 1.0,
      });

      const res = buildAutoFixPatch(style, false, 0.3);
      expect(res.patch).toEqual({ ec: "H", logoScale: 0.4 });
      expect(res.changes).toEqual(["safety level", "picture size"]);
    });

    it("nudges picture tone sliders when logo exists and decode fails", () => {
      const style = makeStyle({
        logo: MOCK_LOGO,
        logoMode: "stitch",
        logoFade: 0.2,
        logoBrightness: 1.1,
        logoContrast: 1.0,
      });

      const res = buildAutoFixPatch(style, true, 0.2);
      expect(res.patch).toEqual({
        logoFade: 0.4,
        logoBrightness: 1.5,
        logoContrast: 1.3,
      });
      expect(res.changes).toEqual(["picture settings"]);
    });

    it("omits picture tone sliders that are already at or above safe floors on decode failure", () => {
      const style = makeStyle({
        logo: MOCK_LOGO,
        logoMode: "stitch",
        logoFade: 0.5,
        logoBrightness: 1.6,
        logoContrast: 1.4,
      });

      const res = buildAutoFixPatch(style, true, 0.2);
      expect(res.patch).toEqual({});
      expect(res.changes).toEqual([]);
    });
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
