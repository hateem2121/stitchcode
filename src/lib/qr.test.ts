import { describe, it, expect } from "vitest";
import DOMPurify from "dompurify";
import {
  activeForegroundColors,
  createMatrix,
  hasDarkOnLightPolarity,
  logoRegionModules,
  luminance,
  contrastRatio,
  minForegroundContrast,
  renderSVG,
  type QRRenderOptions,
} from "./qr";
import { DEFAULT_STYLE, toRenderOptions, type StyleState } from "./style";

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

    it("should emit linearGradient in <defs> with userSpaceOnUse and apply url(#id) fill", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(
        m,
        { ...renderOpts, fgMode: "linear", fg: "#0f172a", fg2: "#0369a1", fgAngle: 135 },
        512,
      );
      const idMatch = svg.match(/<linearGradient id="(qr-fg-\d+)"/);
      expect(idMatch).not.toBeNull();
      const gradId = idMatch![1];
      expect(svg).toContain("<defs>");
      expect(svg).toContain('gradientUnits="userSpaceOnUse"');
      expect(svg).toContain('<stop offset="0%" stop-color="#0f172a"/>');
      expect(svg).toContain('<stop offset="100%" stop-color="#0369a1"/>');
      expect(svg).toContain(`fill="url(#${gradId})"`);
    });

    it("should emit radialGradient in <defs> with userSpaceOnUse and centered coordinates", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(
        m,
        { ...renderOpts, fgMode: "radial", fg: "#3b0764", fg2: "#1e3a8a" },
        512,
      );
      const idMatch = svg.match(/<radialGradient id="(qr-fg-\d+)"/);
      expect(idMatch).not.toBeNull();
      const gradId = idMatch![1];
      const expectedCenter = renderOpts.margin + m.size / 2;
      expect(svg).toContain('gradientUnits="userSpaceOnUse"');
      expect(svg).toContain(`cx="${expectedCenter}"`);
      expect(svg).toContain(`cy="${expectedCenter}"`);
      expect(svg).toContain('<stop offset="0%" stop-color="#3b0764"/>');
      expect(svg).toContain('<stop offset="100%" stop-color="#1e3a8a"/>');
      expect(svg).toContain(`fill="url(#${gradId})"`);
    });

    it("should generate unique gradient IDs across consecutive renderSVG calls", () => {
      const m = createMatrix("https://example.com", "M");
      const opts: QRRenderOptions = {
        ...renderOpts,
        fgMode: "linear",
        fg: "#0f172a",
        fg2: "#0369a1",
        fgAngle: 90,
      };
      const svg1 = renderSVG(m, opts, 512);
      const svg2 = renderSVG(m, opts, 512);
      const id1 = svg1.match(/id="(qr-fg-\d+)"/)?.[1];
      const id2 = svg2.match(/id="(qr-fg-\d+)"/)?.[1];
      expect(id1).toBeTruthy();
      expect(id2).toBeTruthy();
      expect(id1).not.toBe(id2);
    });

    it("should preserve gradient <defs>, <stop>, and url(#...) fills through DOMPurify", () => {
      const m = createMatrix("https://example.com", "M");
      const linearSvg = renderSVG(
        m,
        { ...renderOpts, fgMode: "linear", fg: "#0f172a", fg2: "#0369a1", fgAngle: 45 },
        512,
      );
      const sanitizedLinear = DOMPurify.sanitize(linearSvg, {
        USE_PROFILES: { svg: true, svgFilters: true },
      });
      expect(sanitizedLinear).toContain("<defs>");
      expect(sanitizedLinear).toContain("<linearGradient");
      expect(sanitizedLinear).toContain("<stop");
      expect(sanitizedLinear).toMatch(/fill="url\(#qr-fg-\d+\)"/);

      const radialSvg = renderSVG(
        m,
        { ...renderOpts, fgMode: "radial", fg: "#3b0764", fg2: "#1e3a8a" },
        512,
      );
      const sanitizedRadial = DOMPurify.sanitize(radialSvg, {
        USE_PROFILES: { svg: true, svgFilters: true },
      });
      expect(sanitizedRadial).toContain("<radialGradient");
      expect(sanitizedRadial).toMatch(/fill="url\(#qr-fg-\d+\)"/);
    });

    it("should apply custom eye outer and inner fills to all three finder patterns when enabled", () => {
      const m = createMatrix("https://example.com", "M");
      const svg = renderSVG(
        m,
        {
          ...renderOpts,
          fgMode: "linear",
          fg: "#0f172a",
          fg2: "#0369a1",
          customEyeColors: true,
          eyeOuter: "#7c2d12",
          eyeInner: "#14532d",
        },
        512,
      );
      const outerMatches = svg.match(/width="7" height="7" rx="0" fill="#7c2d12"/g);
      const innerMatches = svg.match(/width="3" height="3" rx="0" fill="#14532d"/g);
      expect(outerMatches).toHaveLength(3);
      expect(innerMatches).toHaveLength(3);
    });

    it("should apply gradient fill to merged logo dark cells in both inlay and stitch modes", () => {
      const m = createMatrix("https://example.com", "H");
      const logoN = 5;
      const inlayGrid = new Uint8Array(logoN * logoN).fill(1);
      const inlaySvg = renderSVG(
        m,
        {
          ...renderOpts,
          ec: "H",
          fgMode: "linear",
          fg: "#0f172a",
          fg2: "#0369a1",
          logoGrid: inlayGrid,
          logoN,
          logoRes: 1,
          logoMode: "inlay",
        },
        512,
      );
      const inlayId = inlaySvg.match(/id="(qr-fg-\d+)"/)?.[1];
      expect(inlayId).toBeTruthy();
      expect(inlaySvg).not.toContain('fill="#0f172a"');

      const stitchGrid = new Uint8Array(logoN * 3 * logoN * 3).fill(1);
      const stitchSvg = renderSVG(
        m,
        {
          ...renderOpts,
          ec: "H",
          fgMode: "radial",
          fg: "#0f172a",
          fg2: "#0369a1",
          logoGrid: stitchGrid,
          logoN,
          logoRes: 3,
          logoMode: "stitch",
        },
        512,
      );
      const stitchId = stitchSvg.match(/id="(qr-fg-\d+)"/)?.[1];
      expect(stitchId).toBeTruthy();
      expect(stitchSvg).not.toContain('fill="#0f172a"');
    });
  });

  describe("worst-case foreground contrast and polarity", () => {
    it("should include only fg in solid mode without custom eyes", () => {
      const colors = activeForegroundColors({
        fg: "#1c1c1a",
        fgMode: "solid",
        fg2: "#eeeeee",
        customEyeColors: false,
        eyeOuter: "#dddddd",
        eyeInner: "#cccccc",
      });
      expect(colors).toEqual(["#1c1c1a"]);
    });

    it("should include fg2 in gradient modes and eyeOuter/eyeInner when custom eyes are enabled", () => {
      const colors = activeForegroundColors({
        fg: "#1c1c1a",
        fgMode: "linear",
        fg2: "#0369a1",
        customEyeColors: true,
        eyeOuter: "#7c2d12",
        eyeInner: "#14532d",
      });
      expect(colors).toEqual(["#1c1c1a", "#0369a1", "#7c2d12", "#14532d"]);
    });

    it("should return the lowest contrast ratio across active gradient stops and eye colors", () => {
      const paleStop = "#cccccc";
      const min = minForegroundContrast(
        {
          fg: "#1c1c1a",
          fgMode: "linear",
          fg2: paleStop,
          customEyeColors: false,
        },
        "#ffffff",
      );
      expect(min).toBeCloseTo(contrastRatio(paleStop, "#ffffff"), 4);
      expect(min).toBeLessThan(4.5);

      const faintEye = minForegroundContrast(
        {
          fg: "#1c1c1a",
          fgMode: "solid",
          customEyeColors: true,
          eyeOuter: "#1c1c1a",
          eyeInner: "#bbbbbb",
        },
        "#ffffff",
      );
      expect(faintEye).toBeCloseTo(contrastRatio("#bbbbbb", "#ffffff"), 4);
      expect(faintEye).toBeLessThan(4.5);
    });

    it("should fail polarity check if any active gradient stop or eye color is lighter than background", () => {
      expect(
        hasDarkOnLightPolarity(
          { fg: "#1c1c1a", fgMode: "linear", fg2: "#ffffff" },
          "#f0eedf",
        ),
      ).toBe(false);

      expect(
        hasDarkOnLightPolarity(
          {
            fg: "#1c1c1a",
            fgMode: "solid",
            customEyeColors: true,
            eyeOuter: "#1c1c1a",
            eyeInner: "#ffffff",
          },
          "#f0eedf",
        ),
      ).toBe(false);

      expect(
        hasDarkOnLightPolarity(
          {
            fg: "#0f172a",
            fgMode: "radial",
            fg2: "#0369a1",
            customEyeColors: true,
            eyeOuter: "#1c1c1a",
            eyeInner: "#14532d",
          },
          "#ffffff",
        ),
      ).toBe(true);
    });
  });

  describe("legacy style compatibility", () => {
    it("should restore legacy StyleState without gradient or eye fields cleanly via DEFAULT_STYLE", () => {
      const legacy = {
        ec: "Q",
        margin: 4,
        fg: "#16336f",
        bg: "#eef2fb",
        dotStyle: "rounded",
        cornerStyle: "square",
        logo: null,
        logoMode: "stitch",
        logoScale: 0.34,
        logoThreshold: 0.5,
        logoBrightness: 1.5,
        logoContrast: 1.2,
        logoFade: 0.25,
        logoEdge: "dither",
        exportPx: 1024,
      } as unknown as StyleState;

      const merged = { ...DEFAULT_STYLE, ...legacy };
      expect(merged.fgMode).toBe("solid");
      expect(merged.customEyeColors).toBe(false);

      const opts = toRenderOptions(legacy, null, 0);
      expect(opts.fgMode).toBe("solid");
      expect(opts.customEyeColors).toBe(false);

      const m = createMatrix("https://example.com", "Q");
      const svg = renderSVG(m, opts, 256);
      expect(svg).not.toContain("<defs>");
      expect(svg).toContain('fill="#16336f"');
    });
  });
});
