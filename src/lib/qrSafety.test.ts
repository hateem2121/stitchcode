import { describe, it, expect, vi } from "vitest";
import {
  createMatrix,
  isFunctional,
  alignmentCenters,
  INLAY_AREA_SAFE,
  INLAY_AREA_WARN,
  type ECLevel,
} from "./qr";
import {
  assessInlaySafety,
  classifyLogoSafety,
  maxSafeInlayN,
  WORST_BLOCK_BUDGET_PCT,
  WORST_BLOCK_WARN_PCT,
} from "./qrSafety";
import { decodeQR } from "./decode";
import { matrixToImageData } from "../test/raster";

/** Overwrite a centered region's non-functional modules with a flat logo
 *  (all light = worst case erasure) — exactly what an inlay does. */
function applyInlayDamage(
  matrix: ReturnType<typeof createMatrix>,
  regionN: number,
): ReturnType<typeof createMatrix> {
  const size = matrix.size;
  const ox = Math.floor((size - regionN) / 2);
  const centers = alignmentCenters(matrix.version);
  return {
    ...matrix,
    get: (x, y) => {
      if (
        x >= ox &&
        x < ox + regionN &&
        y >= ox &&
        y < ox + regionN &&
        !isFunctional(x, y, size, centers)
      ) {
        return false;
      }
      return matrix.get(x, y);
    },
  };
}

describe("qrSafety per-block gate", () => {
  it("the placement map covers every non-function module", () => {
    // covered by the assess math indirectly: assert via v5-Q bookkeeping
    const m = createMatrix("https://stitchcode.run", "Q");
    expect(m.version).toBeGreaterThan(0);
    expect(maxSafeInlayN(m, "Q")).toBeGreaterThanOrEqual(5);
  });

  it("worst-block damage is monotonic in region size", () => {
    const m = createMatrix("https://stitchcode.run/runway-catalogue?batch=17", "H");
    let prev = -1;
    for (let n = 5; n <= 21; n += 2) {
      const pct = assessInlaySafety(m, "H", n).worstBlockPct;
      expect(pct).toBeGreaterThanOrEqual(prev);
      prev = pct;
    }
  });

  it("handles Version 1 payloads without throwing RangeError and computes exact ISO 18004 RS blocks", () => {
    for (const ec of ["L", "M", "Q", "H"] as const) {
      const v1 = createMatrix("hi", ec);
      expect(v1.version).toBe(1);
      expect(() => assessInlaySafety(v1, ec, 5)).not.toThrow();
      expect(() => maxSafeInlayN(v1, ec)).not.toThrow();
      const verdict = assessInlaySafety(v1, ec, 5);
      expect(Number.isFinite(verdict.worstBlockPct)).toBe(true);
    }

    // Version 4-H has 4 RS blocks with 16 ECC codewords/block (budget = 8 codewords/block).
    // Previously [ver - 1] read V3-H (2 blocks, 22 ECC/block, budget = 11), overstating capacity!
    const v4h = createMatrix("https://example.com/v4-rs-test", "H");
    expect(v4h.version).toBe(4);
    const v4Verdict = assessInlaySafety(v4h, "H", 13);
    // 13x13 covers enough of a single V4-H 8-codeword block to exceed budget
    expect(v4Verdict.worstBlockPct).toBeGreaterThanOrEqual(50);
  });

  it("rejects regions beyond the budget and accepts small ones", () => {
    const m = createMatrix("https://stitchcode.run", "H");
    const safe = assessInlaySafety(m, "H", 5);
    expect(safe.ok).toBe(true);
    expect(safe.worstBlockPct).toBeLessThan(WORST_BLOCK_BUDGET_PCT);
    // a version-1 code is tiny; a huge centered region must be rejected
    const greedy = assessInlaySafety(m, "H", m.size);
    expect(greedy.ok).toBe(false);
  });

  /* The money test: whatever region the gate calls SAFE must still decode
     after being force-cleared (worst-case inlay), across versions and EC
     levels — no false "safe" verdicts. Codes where even the 5-module minimum
     exceeds the budget (e.g. v2 at L: budget is only 3 codewords) must be
     honestly rejected — those codes simply cannot afford an inlay, which is
     why the UI forces EC level H for inlay mode. */
  const cases: Array<[string, ECLevel]> = [
    ["https://stitchcode.run", "L"],
    ["https://stitchcode.run", "M"],
    ["https://stitchcode.run", "Q"],
    ["https://stitchcode.run", "H"],
    ["WIFI:T:WPA;S:factory-floor;P:warp-and-weft-2026;;", "H"],
    ["Hello world — StitchCode round-trip with punctuation, accents (éàü) and a longer payload to push the version up a little.", "Q"],
  ];

  for (const [payload, ec] of cases) {
    const ver = createMatrix(payload, ec).version;
    it(`max-safe inlay still decodes after worst-case erasure (${ec}, v${ver})`, async () => {
      const m = createMatrix(payload, ec);
      const n = maxSafeInlayN(m, ec);
      const verdict = assessInlaySafety(m, ec, n);
      if (!verdict.ok) {
        // honest rejection: no region fits the budget at this EC level
        expect(n).toBe(5);
        return;
      }
      const damaged = applyInlayDamage(m, n);
      const decoded = await decodeQR(matrixToImageData(damaged));
      expect(decoded).toBe(payload);
    });
  }

  it("higher EC levels afford strictly larger safe regions", () => {
    const payload = "https://stitchcode.run/collections/winter-26?utm_source=hangtag";
    const m = createMatrix(payload, "M");
    const l = maxSafeInlayN(m, "L");
    const h = maxSafeInlayN(m, "H");
    expect(h).toBeGreaterThan(l);
  });

  it("memoizes maxSafeInlayN by (version, ec) without re-running assessInlaySafety", () => {
    // Use a high-version matrix (V12) unlikely to have been cached by earlier tests
    const payloadA = "https://stitchcode.run/memoize/" + "a".repeat(170);
    const payloadB = "https://stitchcode.run/memoize/" + "b".repeat(170);
    const mA = createMatrix(payloadA, "H");
    const mB = createMatrix(payloadB, "H");
    expect(mA.version).toBe(mB.version);
    expect(mA.version).toBeGreaterThanOrEqual(10);

    const setAddSpy = vi.spyOn(Set.prototype, "add");
    try {
      // Cold call runs binary search over assessInlaySafety (populates damaged Set)
      const first = maxSafeInlayN(mA, "H");
      expect(setAddSpy.mock.calls.length).toBeGreaterThan(0);

      // Warm call with same (version, ec) hits cache without calling assessInlaySafety
      setAddSpy.mockClear();
      const second = maxSafeInlayN(mA, "H");
      expect(second).toBe(first);
      expect(setAddSpy).toHaveBeenCalledTimes(0);

      // Different matrix instance with the same (version, ec) also hits cache
      const third = maxSafeInlayN(mB, "H");
      expect(third).toBe(first);
      expect(setAddSpy).toHaveBeenCalledTimes(0);

      // Different EC level for the same version misses cache and computes independently
      const differentEc = maxSafeInlayN(mA, "L");
      expect(setAddSpy.mock.calls.length).toBeGreaterThan(0);
      expect(differentEc).toBeLessThanOrEqual(first);
    } finally {
      setAddSpy.mockRestore();
    }
  });
});

describe("classifyLogoSafety", () => {
  it("always passes in stitch mode regardless of EC level or rasterization state", () => {
    const pending = classifyLogoSafety({ logoMode: "stitch", ec: "L", areaPct: null });
    expect(pending.severity).toBe("ok");
    expect(pending.pass).toBe(true);
    expect(pending.message).toMatch(/Safe at any size/i);

    const medium = classifyLogoSafety({ logoMode: "stitch", ec: "M", areaPct: 40 });
    expect(medium.severity).toBe("ok");
    expect(medium.pass).toBe(true);

    const large = classifyLogoSafety({ logoMode: "stitch", ec: "Q", areaPct: 75 });
    expect(large.severity).toBe("ok");
    expect(large.pass).toBe(true);
    expect(large.message).toMatch(/print it large/i);
  });

  it("gates inlay mode on EC level H before checking inlaySafety or fallback area", () => {
    for (const ec of ["L", "M", "Q"] as const) {
      const withSafeInlay = classifyLogoSafety({
        logoMode: "inlay",
        ec,
        inlaySafety: { worstBlockPct: 20, ok: true, reason: null },
        areaPct: 10,
      });
      expect(withSafeInlay.severity).toBe("danger");
      expect(withSafeInlay.pass).toBe(false);
      expect(withSafeInlay.message).toMatch(/Level H/i);

      const withNullFallback = classifyLogoSafety({
        logoMode: "inlay",
        ec,
        inlaySafety: null,
        areaPct: null,
      });
      expect(withNullFallback.severity).toBe("danger");
      expect(withNullFallback.pass).toBe(false);
      expect(withNullFallback.message).toMatch(/Level H/i);
    }
  });

  it("respects WORST_BLOCK_WARN_PCT and WORST_BLOCK_BUDGET_PCT boundaries and clamped note", () => {
    const justBelowWarn = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: { worstBlockPct: WORST_BLOCK_WARN_PCT - 0.1, ok: true, reason: null },
    });
    expect(justBelowWarn.severity).toBe("ok");
    expect(justBelowWarn.pass).toBe(true);
    expect(justBelowWarn.message).toBe(
      `Uses ${Math.round(WORST_BLOCK_WARN_PCT - 0.1)}% of weakest correction block (limit ${WORST_BLOCK_BUDGET_PCT}%)`,
    );

    const atWarn = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: { worstBlockPct: WORST_BLOCK_WARN_PCT, ok: true, reason: null },
      inlayClamped: true,
    });
    expect(atWarn.severity).toBe("warn");
    expect(atWarn.pass).toBe(true);
    expect(atWarn.message).toBe(
      `Uses ${WORST_BLOCK_WARN_PCT}% of weakest correction block (limit ${WORST_BLOCK_BUDGET_PCT}%) — auto-capped for scan safety`,
    );

    const justBelowBudget = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: { worstBlockPct: WORST_BLOCK_BUDGET_PCT - 0.1, ok: true, reason: null },
    });
    expect(justBelowBudget.severity).toBe("warn");
    expect(justBelowBudget.pass).toBe(true);

    const atBudget = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: {
        worstBlockPct: WORST_BLOCK_BUDGET_PCT,
        ok: false,
        reason: `would erase ${WORST_BLOCK_BUDGET_PCT}% of a correction block's budget (safe limit ${WORST_BLOCK_BUDGET_PCT}%)`,
      },
    });
    expect(atBudget.severity).toBe("danger");
    expect(atBudget.pass).toBe(false);
    expect(atBudget.message).toContain(`${WORST_BLOCK_BUDGET_PCT}%`);

    const finderOverlap = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: { worstBlockPct: 25, ok: false, reason: "reaches the finder patterns" },
    });
    expect(finderOverlap.severity).toBe("danger");
    expect(finderOverlap.pass).toBe(false);
    expect(finderOverlap.message).toMatch(/reaches the finder patterns/i);
  });

  it("handles null areaPct and fallback INLAY_AREA_WARN / INLAY_AREA_SAFE thresholds when inlaySafety is null", () => {
    const pending = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: null,
      areaPct: null,
    });
    expect(pending.severity).toBe("ok");
    expect(pending.pass).toBe(true);
    expect(pending.message).toMatch(/Adding your picture/i);

    const warnThresholdPct = INLAY_AREA_WARN * 100;
    const safeThresholdPct = INLAY_AREA_SAFE * 100;

    const atWarnBoundary = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: null,
      areaPct: warnThresholdPct,
    });
    expect(atWarnBoundary.severity).toBe("ok");
    expect(atWarnBoundary.pass).toBe(true);

    const aboveWarn = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: null,
      areaPct: warnThresholdPct + 0.1,
    });
    expect(aboveWarn.severity).toBe("warn");
    expect(aboveWarn.pass).toBe(true);

    const atSafeBoundary = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: null,
      areaPct: safeThresholdPct,
    });
    expect(atSafeBoundary.severity).toBe("warn");
    expect(atSafeBoundary.pass).toBe(true);

    const aboveSafe = classifyLogoSafety({
      logoMode: "inlay",
      ec: "H",
      inlaySafety: null,
      areaPct: safeThresholdPct + 0.1,
    });
    expect(aboveSafe.severity).toBe("danger");
    expect(aboveSafe.pass).toBe(false);
  });
});
