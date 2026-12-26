import { describe, it, expect } from "vitest";
import { createMatrix } from "./qr";
import { DEFAULT_STYLE } from "./style";
import { computeIso15415Grade } from "./isoGrade";

describe("isoGrade.ts (ISO/IEC 15415:2024 print quality grader)", () => {
  it("grades a crisp dark-on-white 50mm QR code with verified decode as Grade A (4.0)", () => {
    const m = createMatrix("https://stitchcode.run", "Q");
    const grade = computeIso15415Grade({
      matrix: m,
      style: DEFAULT_STYLE,
      substrateId: "white",
      substrateColor: "#ffffff",
      targetWidthMm: 50,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    expect(grade.letter).toBe("A");
    expect(grade.score).toBeGreaterThanOrEqual(3.5);
    expect(grade.metrics.length).toBe(6);
    expect(grade.xDimMm).toBeGreaterThan(0.8);
  });

  it("penalizes inverted light-on-dark polarity, thin quiet zones, and low contrast accurately", () => {
    const m = createMatrix("https://stitchcode.run", "Q");

    const inverted = computeIso15415Grade({
      matrix: m,
      style: { ...DEFAULT_STYLE, fg: "#ffffff", bg: "#1c1c1a" },
      substrateId: "white",
      substrateColor: "#ffffff",
      targetWidthMm: 50,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    expect(["D", "F"]).toContain(inverted.letter);

    const thinMargin = computeIso15415Grade({
      matrix: m,
      style: { ...DEFAULT_STYLE, margin: 1 },
      substrateId: "white",
      substrateColor: "#ffffff",
      targetWidthMm: 50,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    expect(thinMargin.letter).toBe("F");

    const lowContrast = computeIso15415Grade({
      matrix: m,
      style: { ...DEFAULT_STYLE, fg: "#cccccc", bg: "#ffffff" },
      substrateId: "white",
      substrateColor: "#ffffff",
      targetWidthMm: 50,
      decodeStatus: "fail",
      inlaySafety: null,
    });
    expect(lowContrast.letter).toBe("F");
    expect(lowContrast.score).toBe(0);
  });

  it("accounts for porous fabric dot-gain compensation and narrow physical print widths", () => {
    const dense = createMatrix("https://stitchcode.run/" + "a".repeat(200), "H");
    const tooTiny = computeIso15415Grade({
      matrix: dense,
      style: { ...DEFAULT_STYLE, ec: "H" },
      substrateId: "cotton",
      substrateColor: "#efebe0",
      targetWidthMm: 20,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    const xMetric = tooTiny.metrics.find((x) => x.code === "XDIM");
    expect(xMetric?.grade).toBeLessThanOrEqual(1);

    const cottonNoGain = computeIso15415Grade({
      matrix: createMatrix("https://stitchcode.run", "Q"),
      style: { ...DEFAULT_STYLE, transparentBg: true, dotGain: 0 },
      substrateId: "cotton",
      substrateColor: "#efebe0",
      targetWidthMm: 50,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    const cottonWithGain = computeIso15415Grade({
      matrix: createMatrix("https://stitchcode.run", "Q"),
      style: { ...DEFAULT_STYLE, transparentBg: true, dotGain: 0.06 },
      substrateId: "cotton",
      substrateColor: "#efebe0",
      targetWidthMm: 50,
      decodeStatus: "pass",
      inlaySafety: null,
    });
    expect(cottonWithGain.score).toBeGreaterThanOrEqual(cottonNoGain.score);
  });
});
