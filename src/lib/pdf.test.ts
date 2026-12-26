import { describe, it, expect, vi } from "vitest";
import { unzlibSync, zlibSync } from "fflate";
import {
  buildDrawPlan,
  computeFrameLayout,
  createMatrix,
  logoRegionModules,
  SVG_HALFTONE_OVERLAP,
  type QRRenderOptions,
} from "./qr";
import { renderNUpPDF, renderPDF, renderPDFCompressed, sanitizePdfText } from "./pdf";
import { renderEPS } from "./eps";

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

    const opts: QRRenderOptions = {
      ...baseOpts,
      bg: "transparent",
      logoGrid: grid,
      logoN,
      logoRes: 3,
      logoMode: "stitch",
      dotGain: 0.06,
    };
    const plan = buildDrawPlan(m, opts);
    const bytes = renderPDF(m, opts, { widthMm: 45, cropMarks: false });
    const text = decodeLatin1(bytes);
    const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";
    expect(text).toContain("f*\n");
    // Should NOT paint an opaque white background fill ("1 1 1 rg")
    expect(text).not.toContain("1 1 1 rg");
    // Transparent subtractRect punch-out geometry maps 1:1 to PDF `re` operators
    const rectCmds = plan.commands.filter((c) => c.kind === "rect");
    const finderCmds = plan.commands.filter((c) => c.kind === "evenOddFinder");
    const pdfRects = stream.match(/ re\b/g) ?? [];
    expect(pdfRects.length).toBe(rectCmds.length + finderCmds.length * 3);
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
    expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");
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
    const firstBgIdx = stream.indexOf("1 1 1 rg");
    const lastBgIdx = stream.lastIndexOf("1 1 1 rg");
    const fgIdx = stream.indexOf("0.11 0.11 0.102 rg");
    expect(firstBgIdx).toBeLessThan(fgIdx);
    expect(lastBgIdx).toBeGreaterThan(fgIdx);

    // Byte-accurate xref
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
    expect(decodeLatin1(bytes.subarray(startxref, startxref + 4))).toBe("xref");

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

  it("renders independent frameColor and frameTextColor in vector PDF while keeping QR modules fg", () => {
    const m = createMatrix("https://stitchcode.run/hangtag", "M");
    const bytes = renderPDF(
      m,
      {
        ...baseOpts,
        fg: "#000000",
        bg: "#ffffff",
        frameStyle: "bottom",
        frameText: "ORDER HERE",
        frameColor: "#ff0000",
        frameTextColor: "#00ff00",
      },
      { widthMm: 50, cropMarks: false },
    );
    const text = decodeLatin1(bytes);
    const stream = text.match(/stream\n([\s\S]*?)\nendstream/)?.[1] ?? "";

    // QR modules stay black (0 0 0 rg), frame banner is pure red (1 0 0 rg), caption text is pure green (0 1 0 rg)
    expect(stream).toContain("0 0 0 rg\n");
    expect(stream).toContain("1 0 0 rg\n");
    expect(stream).toContain("BT\n0 1 0 rg\n");
    expect(stream).toContain("(ORDER HERE) Tj");
  });

  function extractFlateStream(pdfBytes: Uint8Array): Uint8Array {
    const text = decodeLatin1(pdfBytes);
    const lenMatch = text.match(/5 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/);
    expect(lenMatch).not.toBeNull();
    const declaredLen = Number(lenMatch![1]);
    const streamStart = lenMatch!.index! + lenMatch![0].length;
    return unzlibSync(pdfBytes.subarray(streamStart, streamStart + declaredLen));
  }

  function assertAllXrefOffsetsExact(pdfBytes: Uint8Array): void {
    const text = decodeLatin1(pdfBytes);
    const startxref = Number(text.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
    expect(decodeLatin1(pdfBytes.subarray(startxref, startxref + 4))).toBe("xref");
    const xrefSection = text.slice(startxref);
    const entryMatches = Array.from(xrefSection.matchAll(/^(\d{10}) 00000 n $/gm));
    expect(entryMatches).toHaveLength(5);
    for (let i = 0; i < entryMatches.length; i++) {
      const off = Number(entryMatches[i][1]);
      const objHeader = `${i + 1} 0 obj\n`;
      expect(decodeLatin1(pdfBytes.subarray(off, off + objHeader.length))).toBe(objHeader);
    }
  }

  it("compresses object 5 with /Filter /FlateDecode via compressStream and preserves exact xref offsets", () => {
    const m = createMatrix("https://stitchcode.run/flate", "M");
    const opts: QRRenderOptions = { ...baseOpts, dotStyle: "rounded", cornerStyle: "rounded" };

    const rawPdf = renderPDF(m, opts, { widthMm: 50, cropMarks: true });
    const rawStream = decodeLatin1(rawPdf).match(/stream\n([\s\S]*?)endstream/)?.[1] ?? "";

    const flatePdf = renderPDF(m, opts, {
      widthMm: 50,
      cropMarks: true,
      compressStream: zlibSync,
    });
    expect(decodeLatin1(flatePdf)).toContain("/Filter /FlateDecode");
    assertAllXrefOffsetsExact(flatePdf);

    const inflated = decodeLatin1(extractFlateStream(flatePdf));
    expect(inflated).toBe(rawStream);
    expect(flatePdf.byteLength).toBeLessThan(rawPdf.byteLength / 3);
  });

  it("compresses with native CompressionStream('deflate') in renderPDFCompressed and falls back cleanly", async () => {
    const m = createMatrix("https://stitchcode.run/native-flate", "M");
    const opts: QRRenderOptions = { ...baseOpts, dotStyle: "dots", cornerStyle: "rounded" };

    const rawPdf = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
    const rawStream = decodeLatin1(rawPdf).match(/stream\n([\s\S]*?)endstream/)?.[1] ?? "";

    const compressedPdf = await renderPDFCompressed(m, opts, { widthMm: 50, cropMarks: false });
    expect(decodeLatin1(compressedPdf)).toContain("/Filter /FlateDecode");
    assertAllXrefOffsetsExact(compressedPdf);
    expect(decodeLatin1(extractFlateStream(compressedPdf))).toBe(rawStream);
    expect(compressedPdf.byteLength).toBeLessThan(rawPdf.byteLength / 3);

    // Fallback when CompressionStream is unavailable
    vi.stubGlobal("CompressionStream", undefined);
    try {
      const fallbackPdf = await renderPDFCompressed(m, opts, { widthMm: 50, cropMarks: false });
      expect(decodeLatin1(fallbackPdf)).not.toContain("/Filter /FlateDecode");
      expect(fallbackPdf).toEqual(rawPdf);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("encodes Latin-1 (0xA0-0xFF) captions as single bytes in both uncompressed and FlateDecode PDFs", async () => {
    const m = createMatrix("https://stitchcode.run/latin1", "M");
    const opts: QRRenderOptions = {
      ...baseOpts,
      frameStyle: "bottom",
      frameText: "CAFÉ £10 ©",
    };

    const rawPdf = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
    assertAllXrefOffsetsExact(rawPdf);
    const rawText = decodeLatin1(rawPdf);
    expect(rawText).toContain("(CAF\xC9 \xA310 \xA9) Tj");

    const compressedPdf = await renderPDFCompressed(m, opts, { widthMm: 50, cropMarks: false });
    assertAllXrefOffsetsExact(compressedPdf);
    const inflated = decodeLatin1(extractFlateStream(compressedPdf));
    expect(inflated).toContain("(CAF\xC9 \xA310 \xA9) Tj");
  });

  it("achieves major payload reduction on dense V13 rounded QR codes for FlateDecode PDF and EPS procedures", async () => {
    const m = createMatrix("https://stitchcode.run/v13/" + "A".repeat(320), "M");
    const opts: QRRenderOptions = { ...baseOpts, dotStyle: "rounded", cornerStyle: "rounded" };

    const rawPdf = renderPDF(m, opts, { widthMm: 50, cropMarks: false });
    const flatePdf = await renderPDFCompressed(m, opts, { widthMm: 50, cropMarks: false });
    const epsBytes = renderEPS(m, opts, { widthMm: 50, cropMarks: false });

    // Uncompressed V13 rounded is ~600 KB; FlateDecode PDF should be >4x smaller and EPS >6x smaller
    expect(flatePdf.byteLength).toBeLessThan(rawPdf.byteLength / 4);
    expect(epsBytes.byteLength).toBeLessThan(rawPdf.byteLength / 6);
  });

  it("emits DeviceCMYK K-only black (0 0 0 1 k) and /BleedBox when colorSpace='cmyk' and cropMarks=true", () => {
    const m = createMatrix("https://stitchcode.run/cmyk", "H");
    const bytes = renderPDF(
      m,
      { ...baseOpts, fg: "#1c1c1a", bg: "#ffffff", frameStyle: "box", frameText: "CARE — €10™" },
      { widthMm: 50, cropMarks: true, colorSpace: "cmyk" },
    );
    const text = decodeLatin1(bytes);
    const stream = text.match(/stream\n([\s\S]*?)endstream/)?.[1] ?? "";

    // Page dictionary carries /MediaBox, /BleedBox, and /TrimBox
    expect(text).toContain("/BleedBox [");
    expect(text).toContain("/TrimBox [");
    // Pure/near-black Studio ink emits crisp K-only black (0 0 0 1 k), NOT 4-plate RGB
    expect(stream).toContain("0 0 0 1 k\n");
    expect(stream).toContain("0 0 0 0 k\n");
    expect(stream).toContain("0 0 0 1 K 0.25 w\n");
    expect(stream).not.toContain(" rg\n");
    // WinAnsi 0x80-0x9F characters (€ = 0x80, — = 0x97, ™ = 0x99) are preserved as single WinAnsi bytes!
    expect(stream).toContain("(CARE \x97 \x8010\x99) Tj");
    assertAllXrefOffsetsExact(bytes);
  });

  it("generates an A4 N-up gang-sheet imposition PDF with exact repeat count, CMYK K-only, and valid xref", async () => {
    const m = createMatrix("https://stitchcode.run/hangtag-gang", "Q");
    const { bytes, cols, rows, count } = await renderNUpPDF(
      m,
      { ...baseOpts, frameStyle: "bottom", frameText: "SCAN HANGTAG" },
      { widthMm: 45, paper: "a4", gapMm: 6, colorSpace: "cmyk" },
    );
    expect(cols).toBeGreaterThanOrEqual(3);
    expect(rows).toBeGreaterThanOrEqual(4);
    expect(count).toBe(cols * rows);
    const text = decodeLatin1(bytes);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    // A4 = 210 x 297 mm -> ~595.276 x 841.89 pt
    const mb = text.match(/\/MediaBox \[0 0 ([0-9.]+) ([0-9.]+)\]/);
    expect(Number(mb![1])).toBeCloseTo((210 * 72) / 25.4, 1);
    expect(Number(mb![2])).toBeCloseTo((297 * 72) / 25.4, 1);
    assertAllXrefOffsetsExact(bytes);
  });
});
