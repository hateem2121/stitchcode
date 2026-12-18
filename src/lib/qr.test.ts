import { describe, it, expect } from "vitest";
import DOMPurify from "dompurify";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderSVG,
  computeFrameLayout,
  getExportDimensions,
  FRAME_CAPTION_MAX,
  FRAME_FONT_FAMILY,
  type FrameStyle,
  type QRRenderOptions,
} from "./qr";
import { DEFAULT_STYLE, normalizeStyle, toRenderOptions } from "./style";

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

    it("keeps unframed SVG output bit-for-bit identical when frameStyle is 'none'", () => {
      const m = createMatrix("https://example.com", "M");
      const baseline = renderSVG(m, renderOpts, 512);
      const explicitNone = renderSVG(
        m,
        {
          ...renderOpts,
          frameStyle: "none",
          frameText: "Scan me",
          frameColor: "#1c1c1a",
          frameTextColor: "#ffffff",
        },
        512,
      );
      expect(explicitNone).toBe(baseline);
    });

    it("renders all active frame presets with matching viewBox and export dimensions", () => {
      const m = createMatrix("https://example.com", "M");
      const styles: FrameStyle[] = ["bottom-bar", "top-bar", "badge", "circle"];
      for (const frameStyle of styles) {
        const svg = renderSVG(
          m,
          {
            ...renderOpts,
            frameStyle,
            frameText: "Scan me",
            frameColor: "#16336f",
            frameTextColor: "#ffffff",
          },
          512,
        );
        const dims = getExportDimensions(m.size, renderOpts.margin, frameStyle, "Scan me", 512);
        expect(svg).toContain(`width="${dims.width}" height="${dims.height}"`);
        expect(svg).toContain("<text");
        expect(svg).toContain("Scan me");
        expect(svg).toContain(FRAME_FONT_FAMILY.replace(/"/g, "&quot;"));
      }
    });

    it("safely escapes special characters in frame captions and survives DOMPurify", () => {
      const m = createMatrix("https://example.com", "M");
      const caption = `A <B> & "C" 'D'`;
      const svg = renderSVG(
        m,
        {
          ...renderOpts,
          frameStyle: "bottom-bar",
          frameText: caption,
          frameColor: "#1c1c1a",
          frameTextColor: "#ffffff",
        },
        512,
      );
      expect(svg).not.toContain("<B>");
      expect(svg).toContain("A &lt;B&gt; &amp; &quot;C&quot; &#39;D&#39;");

      const sanitized = DOMPurify.sanitize(svg, {
        USE_PROFILES: { svg: true, svgFilters: true },
      });
      const container = document.createElement("div");
      container.innerHTML = sanitized;
      const textEl = container.querySelector("text");
      expect(textEl).not.toBeNull();
      expect(textEl?.textContent).toBe(caption);
    });
  });

  describe("computeFrameLayout", () => {
    it("places circular border strictly outside the circumscribed QR + quiet zone diagonal", () => {
      const qrSize = 29;
      const margin = 4;
      const qrTotal = qrSize + margin * 2;
      const halfDiag = (qrTotal * Math.SQRT2) / 2;
      const layout = computeFrameLayout(qrSize, margin, "circle", "Scan me");

      expect(layout.hasFrame).toBe(true);
      expect(layout.circle).toBeDefined();
      expect(layout.circle!.innerRadius).toBeGreaterThanOrEqual(halfDiag);
      expect(layout.pillRect).toBeDefined();
      // Caption pill top must remain strictly below the quiet zone bottom edge
      const quietZoneBottom = layout.qrOriginY + qrTotal;
      expect(layout.pillRect!.y).toBeGreaterThan(quietZoneBottom);
    });

    it("keeps rectangular frame bars strictly outside the quiet zone", () => {
      const qrSize = 25;
      const margin = 4;
      const qrTotal = qrSize + margin * 2;

      const bottom = computeFrameLayout(qrSize, margin, "bottom-bar", "Scan me");
      expect(bottom.barRect!.y).toBeGreaterThanOrEqual(bottom.qrOriginY + qrTotal);

      const top = computeFrameLayout(qrSize, margin, "top-bar", "Scan me");
      expect(top.barRect!.y + top.barRect!.h).toBeLessThanOrEqual(top.qrOriginY);

      const badge = computeFrameLayout(qrSize, margin, "badge", "Scan me");
      expect(badge.pillRect!.y).toBeGreaterThan(badge.qrOriginY + qrTotal);
    });

    it("truncates captions at 28 characters and scales font size down for long text", () => {
      const longText = "A".repeat(45);
      const shortLayout = computeFrameLayout(25, 4, "bottom-bar", "Scan me");
      const longLayout = computeFrameLayout(25, 4, "bottom-bar", longText);

      expect(longLayout.caption.length).toBe(FRAME_CAPTION_MAX);
      expect(longLayout.captionFontSize).toBeLessThan(shortLayout.captionFontSize);
    });
  });

  describe("normalizeStyle (legacy history compatibility)", () => {
    it("fills missing frame fields with DEFAULT_STYLE so legacy entries open as unframed", () => {
      const legacy = {
        ec: "H" as const,
        margin: 4,
        fg: "#16336f",
        bg: "#eef2fb",
        dotStyle: "rounded" as const,
        cornerStyle: "rounded" as const,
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
      const normalized = normalizeStyle(legacy);
      expect(normalized.frameStyle).toBe("none");
      expect(normalized.frameText).toBe(DEFAULT_STYLE.frameText);
      expect(normalized.frameColor).toBe(DEFAULT_STYLE.frameColor);
      expect(normalized.frameTextColor).toBe(DEFAULT_STYLE.frameTextColor);
      expect(normalized.fg).toBe("#16336f");

      const opts = toRenderOptions(normalized, null, 0);
      expect(opts.frameStyle).toBe("none");
    });
  });
});
