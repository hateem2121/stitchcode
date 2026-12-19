import { describe, it, expect } from "vitest";
import { createMatrix, logoRegionModules, type QRRenderOptions } from "./qr";
import { renderPDF, sanitizePdfText } from "./pdf";

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

const baseOpts: QRRenderOptions = {
  ec: "H",
  margin: 4,
  fg: "#1c1c1a",
  bg: "#ffffff",
  dotStyle: "square",
  cornerStyle: "square",
  logoGrid: null,
  logoN: 0,
  logoRes: 1,
  logoMode: "stitch",
  logoScale: 0.34,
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
    const bytes = renderPDF(m, baseOpts, { widthMm: 50, cropMarks: true, bleedMm: 3 });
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
        logoScale: 0.5,
        dotGain: 0.06,
      },
      { widthMm: 45, cropMarks: false },
    );
    const text = decodeLatin1(bytes);
    expect(text).toContain("f*\n");
    // Should NOT paint an opaque white background fill ("1 1 1 rg")
    expect(text).not.toContain("1 1 1 rg");
  });
});
