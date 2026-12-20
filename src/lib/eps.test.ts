import { describe, it, expect } from "vitest";
import {
  buildDrawPlan,
  computeFrameLayout,
  createMatrix,
  logoRegionModules,
  SVG_HALFTONE_OVERLAP,
  type QRRenderOptions,
} from "./qr";
import { renderEPS } from "./eps";
import { stripUnsupportedPdfChars } from "./pdf";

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

describe("eps.ts (pure-TS vector EPS 3.0)", () => {
  it("emits structurally valid EPS 3.0 with exact BoundingBox, HiResBoundingBox, and %%EOF", () => {
    const m = createMatrix("https://stitchcode.run", "M");
    const bytes = renderEPS(m, baseOpts, { widthMm: 45, cropMarks: false });
    const text = decodeLatin1(bytes);

    expect(text.startsWith("%!PS-Adobe-3.0 EPSF-3.0\n")).toBe(true);
    expect(text).toContain("%%BeginProlog\n");
    expect(text).toContain("%%EndProlog\n");
    expect(text).toContain("gsave\n");
    expect(text).toContain("grestore\n");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // 45 mm = 45 * 72 / 25.4 = 127.559 pt
    const expectedPt = (45 * 72) / 25.4;
    const hiRes = text.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
    expect(hiRes).not.toBeNull();
    expect(Number(hiRes![1])).toBeCloseTo(expectedPt, 2);
    expect(Number(hiRes![2])).toBeCloseTo(expectedPt, 2);

    const bbox = text.match(/%%BoundingBox: 0 0 (\d+) (\d+)/);
    expect(bbox).not.toBeNull();
    expect(Number(bbox![1])).toBe(Math.ceil(expectedPt));
    expect(Number(bbox![2])).toBe(Math.ceil(expectedPt));
  });

  it("clamps physical width to 20–300 mm", () => {
    const m = createMatrix("https://stitchcode.run", "M");

    const tiny = decodeLatin1(renderEPS(m, baseOpts, { widthMm: 5, cropMarks: false }));
    const tinyHi = tiny.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
    expect(Number(tinyHi![1])).toBeCloseTo((20 * 72) / 25.4, 2);

    const huge = decodeLatin1(renderEPS(m, baseOpts, { widthMm: 999, cropMarks: false }));
    const hugeHi = huge.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
    expect(Number(hugeHi![1])).toBeCloseTo((300 * 72) / 25.4, 2);
  });

  it("adds 3 mm bleed and 8 crop-mark hairline strokes outside the trim box when cropMarks is true", () => {
    const m = createMatrix("https://stitchcode.run", "M");
    const bytes = renderEPS(m, baseOpts, { widthMm: 50, cropMarks: true });
    const text = decodeLatin1(bytes);

    const hiRes = text.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
    expect(hiRes).not.toBeNull();
    // 50 mm + 2 * (3 mm bleed + 6 mm mark pad) = 68 mm
    expect(Number(hiRes![1])).toBeCloseTo((68 * 72) / 25.4, 2);

    expect(text).toContain("0 0 0 rg 0.25 setlinewidth\n");
    const strokes = text.match(/ l stroke\n/g) ?? [];
    expect(strokes.length).toBe(8);
  });

  it("renders square, dots, and rounded modules plus rounded finder corners with batched fills", () => {
    const m = createMatrix("https://stitchcode.run/styles", "M");

    for (const dotStyle of ["square", "dots", "rounded"] as const) {
      const opts: QRRenderOptions = {
        ...baseOpts,
        dotStyle,
        cornerStyle: dotStyle === "square" ? "square" : "rounded",
        dotGain: 0.04,
      };
      const plan = buildDrawPlan(m, opts);
      const bytes = renderEPS(m, opts, { widthMm: 50, cropMarks: false });
      const text = decodeLatin1(bytes);

      if (dotStyle === "square") {
        const rectCmds = plan.commands.filter((c) => c.kind === "rect");
        const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
        const epsRects = text.match(/ re\b/g) ?? [];
        expect(epsRects.length).toBe(rectCmds.length + finderCmds.length * 2);
      } else {
        const curvedCmds = plan.commands.filter((c) => c.kind === "circle" || c.kind === "roundRect");
        const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
        const bezierOps = text.match(/ c\n/g) ?? [];
        expect(bezierOps.length).toBe(curvedCmds.length * 4 + finderCmds.length * 2 * 4);
      }

      expect(text).toMatch(/^f\*$/m);
      // Consecutive same-color commands are batched: 1 fg non-zero batch + 1 fg even-odd finder batch
      const fgFillOps = text.match(/^0\.11 0\.11 0\.102 rg$/gm) ?? [];
      expect(fgFillOps.length).toBe(2);
    }

    // Expanded dot shapes & independent eye styles
    for (const cfg of [
      { dotStyle: "classy" as const, eyeFrameStyle: "leaf" as const, eyeBallStyle: "dot" as const },
      { dotStyle: "diamond" as const, eyeFrameStyle: "circle" as const, eyeBallStyle: "diamond" as const },
      { dotStyle: "extra-rounded" as const, eyeFrameStyle: "extra-rounded" as const, eyeBallStyle: "leaf" as const },
      { dotStyle: "bars" as const, eyeFrameStyle: "leaf" as const, eyeBallStyle: "square" as const },
    ]) {
      const opts: QRRenderOptions = { ...baseOpts, ...cfg, dotGain: 0.04 };
      const text = decodeLatin1(renderEPS(m, opts, { widthMm: 50, cropMarks: false }));
      expect(text).toMatch(/^f\*$/m);
      expect((text.match(/^0\.11 0\.11 0\.102 rg$/gm) ?? []).length).toBe(2);
    }
  });

  it("supports transparent background, Stitch mode with halftone overlap, Inlay mode, and dotGain", () => {
    const m = createMatrix("https://stitchcode.run/logos", "H");
    const logoN = logoRegionModules(m.size, 0.4);

    // Stitch mode with transparent background
    const stitchN = logoN * 3;
    const stitchGrid = new Uint8Array(stitchN * stitchN);
    for (let i = 0; i < stitchGrid.length; i++) stitchGrid[i] = i % 2;

    // Opaque Stitch mode with halftone overlap
    const opaqueStitchOpts: QRRenderOptions = {
      ...baseOpts,
      bg: "#ffffff",
      logoGrid: stitchGrid,
      logoN,
      logoRes: 3,
      logoMode: "stitch",
      dotGain: 0,
    };
    const stitchPlan = buildDrawPlan(m, opaqueStitchOpts);
    const opaqueStitchText = decodeLatin1(
      renderEPS(m, opaqueStitchOpts, { widthMm: 45, cropMarks: false }),
    );
    expect(opaqueStitchText).toContain("f*\n");

    const halftoneCmd = stitchPlan.commands.find((c) => c.kind === "rect" && c.seam === "halftone");
    expect(halftoneCmd).toBeDefined();
    if (halftoneCmd && halftoneCmd.kind === "rect") {
      const s = ((45 * 72) / 25.4) / stitchPlan.layout.totalW;
      const expectedW = Math.round((halftoneCmd.w + SVG_HALFTONE_OVERLAP) * s * 1000) / 1000;
      const expectedH = Math.round((halftoneCmd.h + SVG_HALFTONE_OVERLAP) * s * 1000) / 1000;
      expect(opaqueStitchText).toContain(` ${expectedW} ${expectedH} re`);
    }

    // Transparent Stitch mode with dotGain omits white background fill
    const stitchGainText = decodeLatin1(
      renderEPS(
        m,
        { ...opaqueStitchOpts, bg: "transparent", dotGain: 0.06 },
        { widthMm: 45, cropMarks: false },
      ),
    );
    expect(stitchGainText).toContain("f*\n");
    expect(stitchGainText).not.toContain("1 1 1 rg");

    // Inlay mode with opaque background
    const inlayGrid = new Uint8Array(logoN * logoN);
    for (let i = 0; i < inlayGrid.length; i++) inlayGrid[i] = i % 2;
    const inlayOpts: QRRenderOptions = {
      ...baseOpts,
      bg: "#ffffff",
      logoGrid: inlayGrid,
      logoN,
      logoRes: 1,
      logoMode: "inlay",
      dotGain: 0.05,
    };
    const inlayPlan = buildDrawPlan(m, inlayOpts);
    const inlayText = decodeLatin1(renderEPS(m, inlayOpts, { widthMm: 50, cropMarks: false }));
    const rectCmds = inlayPlan.commands.filter((c) => c.kind === "rect");
    const finderCmds = inlayPlan.commands.filter((c) => c.kind === "evenOddFinder");
    const epsRects = inlayText.match(/ re\b/g) ?? [];
    expect(epsRects.length).toBe(rectCmds.length + finderCmds.length * 2);
    expect((inlayText.match(/^1 1 1 rg$/gm) ?? []).length).toBe(1);
  });

  it("renders bottom, top, and box CTA frames with ISOLatin1 Helvetica-Bold and sanitized captions", () => {
    const m = createMatrix("https://stitchcode.run/frames", "M");
    const widthMm = 50;
    const trimW = (widthMm * 72) / 25.4;

    for (const frameStyle of ["bottom", "top", "box"] as const) {
      const opts: QRRenderOptions = {
        ...baseOpts,
        frameStyle,
        frameText: "SCAN 🧵 (100%) \\ ok",
      };
      const plan = buildDrawPlan(m, opts);
      const frame = computeFrameLayout(opts, plan.layout, stripUnsupportedPdfChars);
      expect(frame).not.toBeNull();

      const text = decodeLatin1(renderEPS(m, opts, { widthMm, cropMarks: false }));
      expect(text).toContain("%%DocumentNeededResources: font Helvetica-Bold\n");
      expect(text).toContain("/Encoding ISOLatin1Encoding def");
      expect(text).toContain("(SCAN  \\(100%\\) \\\\ ok) show");

      const hiRes = text.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
      expect(Number(hiRes![2]) / Number(hiRes![1])).toBeCloseTo(plan.layout.totalH / plan.layout.totalW, 3);

      // Box frame uses even-odd cutout (f*) in addition to the finder f*
      const evenOddCount = (text.match(/^f\*$/gm) ?? []).length;
      expect(evenOddCount).toBe(frameStyle === "box" ? 2 : 1);

      // Font size matches computeFrameLayout
      const s = trimW / plan.layout.totalW;
      const expectedFontPt = Math.round(Math.max(1, frame!.fontModules * s) * 1000) / 1000;
      const fontMatch = text.match(/\/Helvetica-Bold-Latin1 findfont ([0-9.]+) scalefont setfont/);
      expect(fontMatch).not.toBeNull();
      expect(Number(fontMatch![1])).toBeCloseTo(expectedFontPt, 3);
    }
  });
});
