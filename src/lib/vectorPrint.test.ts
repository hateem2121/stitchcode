import { describe, it, expect } from "vitest";
import { createMatrix, logoRegionModules, type QRRenderOptions } from "./qr";
import { renderEPS } from "./eps";
import { renderPDF } from "./pdf";
import {
  BLEED_MM,
  MM_TO_PT,
  clampVectorPrintWidthMm,
  computeVectorPrintGeometry,
  p,
} from "./vectorPrint";

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

const baseOpts: QRRenderOptions = {
  margin: 4,
  fg: "#1c1c1a",
  bg: "#ffffff",
  dotStyle: "square",
  cornerStyle: "square",
  logoGrid: null,
  logoN: 0,
  logoRes: 1,
  logoMode: "stitch",
};

describe("vectorPrint.ts (shared EPS & PDF print pipeline)", () => {
  describe("clampVectorPrintWidthMm", () => {
    it("preserves fractional millimeter values without rounding", () => {
      expect(clampVectorPrintWidthMm(20.25)).toBe(20.25);
      expect(clampVectorPrintWidthMm(45.5)).toBe(45.5);
      expect(clampVectorPrintWidthMm(123.456)).toBe(123.456);
      expect(clampVectorPrintWidthMm(299.75)).toBe(299.75);
    });

    it("clamps out-of-range values to [20, 300]", () => {
      expect(clampVectorPrintWidthMm(-10)).toBe(20);
      expect(clampVectorPrintWidthMm(0)).toBe(20);
      expect(clampVectorPrintWidthMm(19.99)).toBe(20);
      expect(clampVectorPrintWidthMm(20)).toBe(20);
      expect(clampVectorPrintWidthMm(300)).toBe(300);
      expect(clampVectorPrintWidthMm(300.01)).toBe(300);
      expect(clampVectorPrintWidthMm(999)).toBe(300);
    });

    it("falls back to 50 mm for non-finite inputs", () => {
      expect(clampVectorPrintWidthMm(Number.NaN)).toBe(50);
      expect(clampVectorPrintWidthMm(Number.POSITIVE_INFINITY)).toBe(50);
      expect(clampVectorPrintWidthMm(Number.NEGATIVE_INFINITY)).toBe(50);
    });
  });

  describe("computeVectorPrintGeometry", () => {
    it("computes unrounded trim, bleed, mark padding, and page box dimensions", () => {
      const geo = computeVectorPrintGeometry(
        { totalW: 40, totalH: 50 },
        { widthMm: 45.5, cropMarks: true },
      );

      expect(geo.widthMm).toBe(45.5);
      expect(geo.trimW).toBeCloseTo(45.5 * MM_TO_PT, 6);
      expect(geo.trimH).toBeCloseTo(45.5 * MM_TO_PT * 1.25, 6);
      expect(geo.bleedPt).toBeCloseTo(BLEED_MM * MM_TO_PT, 6);
      expect(geo.markPadPt).toBeCloseTo(6 * MM_TO_PT, 6);
      expect(geo.outerPad).toBeCloseTo(9 * MM_TO_PT, 6);
      expect(geo.pageW).toBeCloseTo(geo.trimW + geo.outerPad * 2, 6);
      expect(geo.pageH).toBeCloseTo(geo.trimH + geo.outerPad * 2, 6);
      expect(geo.originX).toBe(geo.outerPad);
      expect(geo.trimBottom).toBe(geo.outerPad);
      expect(geo.trimTop).toBeCloseTo(geo.outerPad + geo.trimH, 6);
    });
  });

  describe("EPS and PDF geometry parity", () => {
    it("preserves identical fractional-width page boxes across EPS and PDF", () => {
      const m = createMatrix("https://stitchcode.run/fractional", "M");
      const widthMm = 45.75;
      const expectedPt = widthMm * MM_TO_PT;

      const epsText = decodeLatin1(renderEPS(m, baseOpts, { widthMm, cropMarks: false }));
      const pdfText = decodeLatin1(renderPDF(m, baseOpts, { widthMm, cropMarks: false }));

      const epsHiRes = epsText.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
      const pdfMedia = pdfText.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);

      expect(epsHiRes).not.toBeNull();
      expect(pdfMedia).not.toBeNull();
      expect(epsHiRes![1]).toBe(p(expectedPt));
      expect(epsHiRes![2]).toBe(p(expectedPt));
      expect(pdfMedia![1]).toBe(epsHiRes![1]);
      expect(pdfMedia![2]).toBe(epsHiRes![2]);
    });

    it("falls back to 50 mm identically in EPS and PDF for non-finite widthMm", () => {
      const m = createMatrix("https://stitchcode.run/nan", "M");
      const expectedPt = p(50 * MM_TO_PT);

      const epsText = decodeLatin1(renderEPS(m, baseOpts, { widthMm: Number.NaN, cropMarks: false }));
      const pdfText = decodeLatin1(renderPDF(m, baseOpts, { widthMm: Number.POSITIVE_INFINITY, cropMarks: false }));

      expect(epsText).toContain(`%%HiResBoundingBox: 0 0 ${expectedPt} ${expectedPt}\n`);
      expect(pdfText).toContain(`/MediaBox [0 0 ${expectedPt} ${expectedPt}]`);
    });

    it("emits identical path geometry, caption coordinates, and crop-mark coordinates in EPS and PDF", () => {
      const m = createMatrix("https://stitchcode.run/parity", "H");
      const logoN = logoRegionModules(m.size, 0.4);
      const stitchGrid = new Uint8Array((logoN * 3) ** 2);
      for (let i = 0; i < stitchGrid.length; i++) stitchGrid[i] = i % 2;

      const variants: Array<{ opts: QRRenderOptions; widthMm: number; cropMarks: boolean }> = [
        { opts: baseOpts, widthMm: 50, cropMarks: true },
        {
          opts: { ...baseOpts, dotStyle: "dots", eyeFrameStyle: "rounded", eyeBallStyle: "rounded", dotGain: 0.04 },
          widthMm: 62.5,
          cropMarks: false,
        },
        {
          opts: { ...baseOpts, dotStyle: "classy", eyeFrameStyle: "leaf", eyeBallStyle: "dot", dotGain: 0.05 },
          widthMm: 50,
          cropMarks: false,
        },
        {
          opts: { ...baseOpts, dotStyle: "diamond", eyeFrameStyle: "circle", eyeBallStyle: "diamond", dotGain: 0.03 },
          widthMm: 48,
          cropMarks: true,
        },
        {
          opts: { ...baseOpts, dotStyle: "extra-rounded", eyeFrameStyle: "extra-rounded", eyeBallStyle: "leaf", dotGain: 0.06 },
          widthMm: 52,
          cropMarks: false,
        },
        {
          opts: { ...baseOpts, dotStyle: "bars", eyeFrameStyle: "leaf", eyeBallStyle: "square", dotGain: 0.04 },
          widthMm: 60,
          cropMarks: true,
        },
        {
          opts: {
            ...baseOpts,
            bg: "transparent",
            logoGrid: stitchGrid,
            logoN,
            logoRes: 3,
            logoMode: "stitch",
            dotGain: 0.05,
            frameStyle: "box",
            frameText: "SCAN 🧵 (100%)",
          },
          widthMm: 55.25,
          cropMarks: true,
        },
      ];

      for (const { opts, widthMm, cropMarks } of variants) {
        const epsText = decodeLatin1(renderEPS(m, opts, { widthMm, cropMarks }));
        const pdfText = decodeLatin1(renderPDF(m, opts, { widthMm, cropMarks }));

        const epsHiRes = epsText.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
        const pdfMedia = pdfText.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
        expect(epsHiRes?.[1]).toBe(pdfMedia?.[1]);
        expect(epsHiRes?.[2]).toBe(pdfMedia?.[2]);

        const epsBody = epsText.match(/gsave\nscDict begin\n([\s\S]*?)end\ngrestore/)?.[1] ?? "";
        const pdfStream = pdfText.match(/stream\n([\s\S]*?)endstream/)?.[1] ?? "";

        // Normalize only the three dialect differences in EPS to verify 100% geometry identity with PDF
        const normalizedEpsBody = epsBody
          .replace(/^newpath\n/gm, "")
          .replace(
            /\/Helvetica-Bold findfont\n[\s\S]*?\/Helvetica-Bold-Latin1 findfont ([0-9.]+) scalefont setfont\n([0-9.]+ [0-9.]+ [0-9.]+) rg\n([0-9.]+) ([0-9.]+) m \((.*)\) show\n/,
            "BT\n$2 rg\n/F1 $1 Tf\n$3 $4 Td\n($5) Tj\nET\n",
          )
          .replace("0 0 0 rg 0.25 setlinewidth\n", "0 0 0 RG 0.25 w\n")
          .replace(/^newpath (.* l )stroke$/gm, "$1S");

        expect(normalizedEpsBody).toBe(pdfStream);
      }
    });
  });
});
