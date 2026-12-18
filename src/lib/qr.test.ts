import { describe, it, expect } from "vitest";
import DOMPurify from "dompurify";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderSVG,
  type QRRenderOptions,
} from "./qr";
import { svgToImageData } from "../test/raster";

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

    it("omits background rect and uses evenodd finder cutouts when bg is transparent", () => {
      const m = createMatrix("https://example.com", "M");
      for (const cornerStyle of ["square", "rounded"] as const) {
        const svg = renderSVG(
          m,
          { ...renderOpts, bg: "transparent", cornerStyle },
          512,
        );
        expect(svg).not.toContain('fill="transparent"');
        const total = m.size + renderOpts.margin * 2;
        expect(svg).not.toContain(`<rect width="${total}" height="${total}"`);
        const evenoddMatches = svg.match(/fill-rule="evenodd"/g) ?? [];
        expect(evenoddMatches.length).toBe(3);

        const sanitized = DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
        });
        expect((sanitized.match(/fill-rule="evenodd"/g) ?? []).length).toBe(3);
      }
    });

    it("omits base data modules in inlay logo region and leaves light inlay cells transparent", () => {
      const m = createMatrix("https://example.com/inlay-alpha-test", "H");
      const logoN = 7;
      // All-light inlay grid (all zeros)
      const emptyLogo = new Uint8Array(logoN * logoN);
      const svg = renderSVG(
        m,
        {
          ...renderOpts,
          ec: "H",
          bg: "transparent",
          logoMode: "inlay",
          logoGrid: emptyLogo,
          logoN,
          logoRes: 1,
        },
        512,
      );
      expect(svg).not.toContain('fill="transparent"');
      const ox = Math.floor((m.size - logoN) / 2);
      // Center of the code (ox + 3, ox + 3) is a non-functional data region;
      // verify no dark base rect was emitted for a dark module inside the inlay region
      // except for functional patterns (like timing row/col 6).
      const mg = renderOpts.margin;
      const pxPerModule = 4;
      const img = svgToImageData(svg, pxPerModule);
      let checkedDataModule = false;
      for (let y = ox; y < ox + logoN; y++) {
        for (let x = ox; x < ox + logoN; x++) {
          if (x === 6 || y === 6 || !m.get(x, y)) continue;
          // Skip alignment pattern region around (m.size - 7, m.size - 7)
          if (Math.abs(x - (m.size - 7)) <= 2 && Math.abs(y - (m.size - 7)) <= 2) continue;
          const px = (mg + x) * pxPerModule + 1;
          const py = (mg + y) * pxPerModule + 1;
          const alpha = img.data[(py * img.width + px) * 4 + 3];
          expect(alpha).toBe(0);
          checkedDataModule = true;
        }
      }
      expect(checkedDataModule).toBe(true);
    });

    it("cuts transparent light dots through stitch-mode halftone with unique DOMPurify-safe mask IDs", () => {
      const m = createMatrix("https://example.com/stitch-alpha-test", "Q");
      const logoN = 7;
      const res = 3;
      // Solid dark logo halftone so every sub-cell is dark and mask cutouts are required
      const darkLogo = new Uint8Array(logoN * res * logoN * res).fill(1);
      const opts: QRRenderOptions = {
        ...renderOpts,
        ec: "Q",
        bg: "transparent",
        logoMode: "stitch",
        logoGrid: darkLogo,
        logoN,
        logoRes: res,
      };
      const svg1 = renderSVG(m, opts, 512);
      const svg2 = renderSVG(m, opts, 512);

      expect(svg1).not.toContain('fill="transparent"');
      expect(svg1).toContain("<defs><mask id=\"sc-mask-");
      expect(svg1).toContain('mask="url(#sc-mask-');

      const id1 = svg1.match(/id="(sc-mask-\d+)"/)?.[1];
      const id2 = svg2.match(/id="(sc-mask-\d+)"/)?.[1];
      expect(id1).toBeTruthy();
      expect(id2).toBeTruthy();
      expect(id1).not.toBe(id2);

      const sanitized = DOMPurify.sanitize(svg1, {
        USE_PROFILES: { svg: true, svgFilters: true },
      });
      expect(sanitized).toContain("<mask");
      expect(sanitized).toContain(`id="${id1}"`);
      expect(sanitized).toContain(`mask="url(#${id1})"`);
    });
  });
});
