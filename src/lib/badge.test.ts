import { describe, it, expect } from "vitest";
import {
  buildDrawPlan,
  computeBadgeLayout,
  createMatrix,
  isSafeImageDataUri,
  renderSVG,
} from "./qr";
import { assessInlaySafety, maxSafeInlayN, WORST_BLOCK_BUDGET_PCT } from "./qrSafety";
import {
  DEFAULT_STYLE,
  renderStyledSVG,
  resolveLogoRegion,
  toRenderOptions,
  type StyleState,
} from "./style";
import { ICON_GALLERY } from "./iconGallery";
import { unpackHistory } from "./history";

describe("Color badge mode (qr.ts + style.ts + history.ts)", () => {
  const igIcon = ICON_GALLERY.find((i) => i.id === "instagram")!;

  it("validates safe data:image/ URIs and rejects external or script URIs", () => {
    expect(isSafeImageDataUri(igIcon.dataUrl)).toBe(true);
    expect(isSafeImageDataUri("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isSafeImageDataUri("data:image/jpeg;base64,/9j/4AAQ")).toBe(true);
    expect(isSafeImageDataUri("data:image/webp;base64,UklGR")).toBe(true);
    expect(isSafeImageDataUri("https://example.com/logo.png")).toBe(false);
    expect(isSafeImageDataUri("http://example.com/logo.png")).toBe(false);
    expect(isSafeImageDataUri("javascript:alert(1)")).toBe(false);
    expect(isSafeImageDataUri("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeImageDataUri(null)).toBe(false);
  });

  it("caps Color badge cutout width to maxSafeInlayN and stays within 70% worst RS block budget", () => {
    const m = createMatrix("https://stitchcode.run/badge-test", "H");
    const safeMax = maxSafeInlayN(m, "H");
    const region = resolveLogoRegion(m, "badge", 0.9, "H");

    expect(region.n).toBeLessThanOrEqual(safeMax);
    expect(region.clamped).toBe(true);
    const safety = assessInlaySafety(m, "H", region.n);
    expect(safety.ok).toBe(true);
    expect(safety.worstBlockPct).toBeLessThan(WORST_BLOCK_BUDGET_PCT);
  });

  it("renders full-color badge SVG with backdrop, clipPath, and embedded data:image/ URI", async () => {
    const style: StyleState = {
      ...DEFAULT_STYLE,
      ec: "H",
      logo: igIcon.dataUrl,
      logoMode: "badge",
      logoScale: 0.24,
      badgeBackdrop: "solid",
      badgeShape: "rounded",
    };
    const svg = await renderStyledSVG("https://stitchcode.run", style, 512);
    expect(svg).toContain("<clipPath");
    expect(svg).toContain('<image href="data:image/svg+xml,');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toContain('<rect x="');

    // Circle shape with no backdrop omits backdrop circle and clips with <circle>
    const circleNone = await renderStyledSVG(
      "https://stitchcode.run",
      { ...style, badgeBackdrop: "none", badgeShape: "circle" },
      512,
    );
    expect(circleNone).toContain("<clipPath");
    expect(circleNone).toContain("<circle cx=");
    expect(circleNone).toContain('<image href="data:image/svg+xml,');
  });

  it("refuses to embed unsafe external URLs in renderSVG badge mode", () => {
    const m = createMatrix("https://stitchcode.run", "H");
    const opts = toRenderOptions(
      { ...DEFAULT_STYLE, ec: "H", logo: "https://evil.example/x.png", logoMode: "badge" },
      null,
      7,
    );
    const plan = buildDrawPlan(m, opts);
    expect(computeBadgeLayout(m, opts, plan.layout)).toBeNull();
    const svg = renderSVG(m, opts, 256);
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("evil.example");
  });

  it("preserves functional patterns (alignment pattern) on V7+ QR codes in badge mode", () => {
    // Long payload forces Version 7+ which has a centered alignment pattern at (mid, mid)
    const longPayload = "https://stitchcode.run/v7-alignment-test/" + "a".repeat(90);
    const m = createMatrix(longPayload, "H");
    expect(m.version).toBeGreaterThanOrEqual(7);

    const n = resolveLogoRegion(m, "badge", 0.24, "H").n;
    const opts = toRenderOptions(
      { ...DEFAULT_STYLE, ec: "H", logo: igIcon.dataUrl, logoMode: "badge" },
      null,
      n,
    );
    const svg = renderSVG(m, opts, 512);
    // Functional overlay paths appear AFTER the <image> element so alignment patterns are never covered
    const imageIdx = svg.indexOf("<image ");
    const lastPathIdx = svg.lastIndexOf("<path ");
    expect(imageIdx).toBeGreaterThan(0);
    expect(lastPathIdx).toBeGreaterThan(imageIdx);
  });

  it("unpacks legacy stitch and inlay history items without badge fields cleanly", () => {
    const legacy = [
      {
        id: "legacy-1",
        ts: 1700000000000,
        type: "url",
        forms: { url: "https://example.com" },
        style: {
          ec: "H",
          margin: 4,
          fg: "#1c1c1a",
          bg: "#ffffff",
          transparentBg: false,
          dotStyle: "square",
          cornerStyle: "square",
          logo: null,
          logoMode: "inlay",
          logoScale: 0.3,
          logoThreshold: 0.5,
          logoBrightness: 1.5,
          logoContrast: 1.2,
          logoFade: 0.25,
          logoEdge: "dither",
          frameStyle: "none",
          frameText: "SCAN ME",
          dotGain: 0,
          pdfWidthMm: 50,
          pdfCropMarks: true,
          exportPx: 1024,
        },
        payload: "https://example.com",
      },
    ];

    const unpacked = unpackHistory(legacy);
    expect(unpacked).toHaveLength(1);
    expect(unpacked[0].style.logoMode).toBe("inlay");
    // toRenderOptions defaults missing badge fields cleanly
    const renderOpts = toRenderOptions(unpacked[0].style, null, 0);
    expect(renderOpts.badgeBackdrop).toBe("solid");
    expect(renderOpts.badgeShape).toBe("rounded");
  });
});
