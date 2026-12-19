import { describe, it, expect } from "vitest";
import {
  buildDrawPlan,
  computeFrameLayout,
  createMatrix,
  logoRegionModules,
  SVG_HALFTONE_OVERLAP,
  type QRRenderOptions,
} from "./qr";
import { renderPDF, sanitizePdfText } from "./pdf";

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

describe("pdf.ts (pure-TS vector PDF 1.4)", () => {
  it("emits structurally valid PDF 1.4 with exact mm->pt MediaBox and byte-accurate xref", () => {
    const m = createMatrix("https://stitchcode.run", "M");
    const bytes = renderPDF(m, baseOpts, { widthMm: 50, cropMarks: false });
    const text = decodeLatin1(bytes);

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text).toContain("\nxref\n");
    expect(text).toContain("\nstartxref\n");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);

    // 50 mm = 50 * 72 / 25.4 = 141.732 pt
    const mb = text.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
    expect(mb).not.toBeNull();
    expect(Number(mb![1])).toBeCloseTo((50 * 72) / 25.4, 1);
    expect(Number(mb![2])).toBeCloseTo((50 * 72) / 25.4, 1);

    // Verify startxref points directly at "xref"
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
    expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");
  });

  it("adds bleed and 8 crop-mark line segments outside the trim box when cropMarks is true", () => {
    const m = createMatrix("https://stitchcode.run", "M");
    const bytes = renderPDF(m, baseOpts, { widthMm: 50, cropMarks: true });
    const text = decodeLatin1(bytes);

    expect(text).toContain("/TrimBox [");
    const mb = text.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
    expect(Number(mb![1])).toBeGreaterThan((50 * 72) / 25.4 + 20);
    // 8 registration hairline strokes ("S")
    const strokeMatches = text.match(/ l S\n/g) ?? [];
    expect(strokeMatches.length).toBe(8);
  });

  it("scales height proportionally when a CTA frame is active", () => {
    const m = createMatrix("https://stitchcode.run", "H");
    const bytes = renderPDF(
      m,
      { ...baseOpts, frameStyle: "bottom", frameText: "SCAN ME" },
      { widthMm: 50, cropMarks: false },
    );
    const text = decodeLatin1(bytes);
    const mb = text.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
    expect(Number(mb![2])).toBeGreaterThan(Number(mb![1]));
    expect(text).toContain("BT\n");
    expect(text).toContain("(SCAN ME) Tj");
    expect(text).toContain("ET\n");
  });

  it("sanitizes non-Latin/emoji characters cleanly without corrupting PDF syntax", () => {
    const clean = sanitizePdfText("SCAN 🧵 (100%) \\ ok");
    expect(clean.hadUnsupportedChars).toBe(true);
    expect(clean.text).toBe("SCAN  \\(100%\\) \\\\ ok");

    const m = createMatrix("https://stitchcode.run", "H");
    const bytes = renderPDF(
      m,
      { ...baseOpts, frameStyle: "bottom", frameText: "SCAN 🧵 (100%)" },
      { widthMm: 40, cropMarks: false },
    );
    const text = decodeLatin1(bytes);
    expect(text).toContain("(SCAN  \\(100%\\)) Tj");
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
    expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");

    // Whitespace-only after stripping unsupported chars falls back cleanly to SCAN ME
    const blankEmoji = decodeLatin1(
      renderPDF(m, { ...baseOpts, frameStyle: "bottom", frameText: "🧵   🧵" }, { widthMm: 40, cropMarks: false }),
    );
    expect(blankEmoji).toContain("(SCAN ME) Tj");

    // Font sizing and X centering use sanitized visible charCount, not raw emoji length
    const withEmojis = decodeLatin1(
      renderPDF(
        m,
        { ...baseOpts, frameStyle: "bottom", frameText: "🧵🧵🧵🧵🧵🧵🧵🧵 HI" },
        { widthMm: 40, cropMarks: false },
      ),
    );
    const plain = decodeLatin1(
      renderPDF(m, { ...baseOpts, frameStyle: "bottom", frameText: "HI" }, { widthMm: 40, cropMarks: false }),
    );
    expect(withEmojis.match(/\/F1 ([0-9.]+) Tf\n([0-9.]+) /)).toEqual(
      plain.match(/\/F1 ([0-9.]+) Tf\n([0-9.]+) /),
    );

    // Narrow 20 mm width with 32-char caption shrinks below 5 pt so it never overflows trim width
    const narrow = decodeLatin1(
      renderPDF(
        m,
        { ...baseOpts, frameStyle: "bottom", frameText: "ABCDEFGHIJKLMNOPQRSTUVWXYZ123456" },
        { widthMm: 20, cropMarks: false },
      ),
    );
    const narrowFont = Number(narrow.match(/\/F1 ([0-9.]+) Tf/)?.[1]);
    expect(narrowFont).toBeLessThan(5);
  });

  it("supports transparent background, even-odd finder rings (f*), stitch mode, and dotGain", () => {
    const m = createMatrix("https://stitchcode.run/garment", "H");
    const logoN = logoRegionModules(m.size, 0.5);
    const N = logoN * 3;
    const grid = new Uint8Array(N * N);
    for (let i = 0; i < grid.length; i++) grid[i] = i % 2;

    const bytes = renderPDF(
      m,
      {
        ...baseOpts,
        bg: "transparent",
        logoGrid: grid,
        logoN,
        logoRes: 3,
        logoMode: "stitch",
        dotGain: 0.06,
      },
      { widthMm: 45, cropMarks: false },
    );
    const text = decodeLatin1(bytes);
    expect(text).toContain("f*\n");
    // Should NOT paint an opaque white background fill ("1 1 1 rg")
    expect(text).not.toContain("1 1 1 rg");
  });

  it("matches buildDrawPlan command parity in opaque stitch mode with halftone overlap and no redundant htBg", () => {
    const m = createMatrix("https://stitchcode.run/opaque-stitch", "H");
    const logoN = logoRegionModules(m.size, 0.5);
    const N = logoN * 3;
    const grid = new Uint8Array(N * N);
    for (let i = 0; i < grid.length; i++) grid[i] = i % 2;

    const opts: QRRenderOptions = {
      ...baseOpts,
      bg: "#ffffff",
      logoGrid: grid,
      logoN,
      logoRes: 3,
      logoMode: "stitch",
    };
    const plan = buildDrawPlan(m, opts);
    const bytes = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
    const text = decodeLatin1(bytes);
    const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";

    // Every rect command + 3 square subpaths per finder maps 1:1 to PDF `re` operators
    const rectCmds = plan.commands.filter((c) => c.kind === "rect");
    const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
    const pdfRects = stream.match(/ re\b/g) ?? [];
    expect(pdfRects.length).toBe(rectCmds.length + finderCmds.length * 3);

    // Opaque stitch emits white (`1 1 1 rg`) only for page background + pass-2 light lattice/functional batch (no redundant htBg)
    const bgFills = stream.match(/^1 1 1 rg$/gm) ?? [];
    expect(bgFills.length).toBe(2);

    // Halftone rects include SVG_HALFTONE_OVERLAP in PDF coordinates
    const halftoneCmd = plan.commands.find((c) => c.kind === "rect" && c.seam === "halftone");
    expect(halftoneCmd).toBeDefined();
    if (halftoneCmd && halftoneCmd.kind === "rect") {
      const s = ((50 * 72) / 25.4) / plan.layout.totalW;
      const expectedW = Math.round((halftoneCmd.w + SVG_HALFTONE_OVERLAP) * s * 1000) / 1000;
      const expectedH = Math.round((halftoneCmd.h + SVG_HALFTONE_OVERLAP) * s * 1000) / 1000;
      expect(stream).toContain(` ${expectedW} ${expectedH} re`);
    }
  });

  it("matches buildDrawPlan command parity in inlay mode with no redundant inBg fill", () => {
    const m = createMatrix("https://stitchcode.run/inlay", "H");
    const logoN = logoRegionModules(m.size, 0.3);
    const grid = new Uint8Array(logoN * logoN);
    for (let i = 0; i < grid.length; i++) grid[i] = i % 2;

    for (const dotGain of [0, 0.06]) {
      const opts: QRRenderOptions = {
        ...baseOpts,
        bg: "#ffffff",
        logoGrid: grid,
        logoN,
        logoRes: 1,
        logoMode: "inlay",
        dotGain,
      };
      const plan = buildDrawPlan(m, opts);
      const bytes = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
      const text = decodeLatin1(bytes);
      const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";

      const rectCmds = plan.commands.filter((c) => c.kind === "rect");
      const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
      const pdfRects = stream.match(/ re\b/g) ?? [];
      expect(pdfRects.length).toBe(rectCmds.length + finderCmds.length * 3);

      // Inlay only emits white background once (page background; zero redundant inBg fill)
      const bgFills = stream.match(/^1 1 1 rg$/gm) ?? [];
      expect(bgFills.length).toBe(1);
    }
  });

  it("renders non-square dot styles (dots, rounded) and rounded finder corners with batched fills", () => {
    const m = createMatrix("https://stitchcode.run/styles", "M");

    for (const dotStyle of ["dots", "rounded"] as const) {
      const opts: QRRenderOptions = {
        ...baseOpts,
        dotStyle,
        cornerStyle: "rounded",
        dotGain: 0.04,
      };
      const plan = buildDrawPlan(m, opts);
      const bytes = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
      const text = decodeLatin1(bytes);
      const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";

      // Non-square modules + rounded finders emit cubic Bézier curves (4 curves per circle/roundRect)
      const curvedCmds = plan.commands.filter((c) => c.kind === "circle" || c.kind === "roundRect");
      const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
      const bezierOps = stream.match(/ c\n/g) ?? [];
      expect(bezierOps.length).toBe(curvedCmds.length * 4 + finderCmds.length * 3 * 4);
      expect(stream).toMatch(/^f\*$/m);

      // Consecutive same-color commands are batched: 1 fg non-zero batch + 1 fg even-odd finder batch
      const fgFillOps = stream.match(/^0\.11 0\.11 0\.102 rg$/gm) ?? [];
      expect(fgFillOps.length).toBe(2);

      // Byte-accurate xref
      const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
      expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");
    }
  });

  it("matches computeFrameLayout geometry and caption sizing across box, top, and bottom frames", () => {
    const m = createMatrix("https://stitchcode.run/frames", "M");
    const widthMm = 50;
    const trimW = (widthMm * 72) / 25.4;

    for (const frameStyle of ["bottom", "top", "box"] as const) {
      const opts: QRRenderOptions = {
        ...baseOpts,
        frameStyle,
        frameText: "ORDER NOW",
      };
      const plan = buildDrawPlan(m, opts);
      const frame = computeFrameLayout(opts, plan.layout);
      expect(frame).not.toBeNull();

      const bytes = renderPDF(m, opts, { widthMm, cropMarks: false });
      const text = decodeLatin1(bytes);
      const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";

      const mb = text.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
      expect(mb).not.toBeNull();
      expect(Number(mb![2]) / Number(mb![1])).toBeCloseTo(plan.layout.totalH / plan.layout.totalW, 3);

      // Box frame uses even-odd cutout (`f*`) in addition to the finder `f*`
      const evenOddCount = (stream.match(/^f\*$/gm) ?? []).length;
      expect(evenOddCount).toBe(frameStyle === "box" ? 2 : 1);

      // PDF font size matches shared computeFrameLayout fontModules * scale
      const s = trimW / plan.layout.totalW;
      const expectedFontPt = Math.round(Math.max(1, frame!.fontModules * s) * 1000) / 1000;
      const fontMatch = stream.match(/\/F1 ([0-9.]+) Tf/);
      expect(fontMatch).not.toBeNull();
      expect(Number(fontMatch![1])).toBeCloseTo(expectedFontPt, 3);
      expect(stream).toContain("(ORDER NOW) Tj");
    }
  });

  it("embeds a FlateDecode RGB /XObject image with byte-accurate xref in Color badge mode", () => {
    const m = createMatrix("https://stitchcode.run/badge-pdf", "H");
    const w = 16;
    const h = 16;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      rgb[i * 3] = 225;
      rgb[i * 3 + 1] = 48;
      rgb[i * 3 + 2] = 108;
    }

    for (const [badgeBackdrop, badgeShape] of [
      ["solid", "rounded"],
      ["none", "circle"],
    ] as const) {
      const bytes = renderPDF(
        m,
        {
          ...baseOpts,
          logoMode: "badge",
          logoN: 7,
          logoSrc: "data:image/png;base64,iVBORw0KGgo=",
          badgeBackdrop,
          badgeShape,
        },
        { widthMm: 50, cropMarks: false, badgeImage: { width: w, height: h, rgb } },
      );
      const text = decodeLatin1(bytes);

      expect(text).toContain("/XObject << /Im1 6 0 R >>");
      expect(text).toContain("/Subtype /Image");
      expect(text).toContain("/ColorSpace /DeviceRGB");
      expect(text).toContain("/Filter /FlateDecode");
      expect(text).toContain("/Im1 Do\n");
      expect(text).toContain("W n\n");

      // Verify startxref points directly at "xref" even with binary FlateDecode stream
      const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
      expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");
    }
  });
});
