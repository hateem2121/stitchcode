import { describe, it, expect, vi } from "vitest";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderCanvas,
  renderSVG,
  type DotStyle,
  type CornerStyle,
  type QRRenderOptions,
} from "./qr";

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
      margin: 4,
      fg: "#1c1c1a",
      bg: "#ffffff",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "inlay",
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
        logoGrid,
        logoN,
        logoRes,
        logoMode: "stitch",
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

    it("throws a descriptive Error when canvas 2D context is unavailable", async () => {
      const m = createMatrix("https://example.com", "M");
      const spy = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
      try {
        await expect(renderCanvas(m, renderOpts, 256)).rejects.toThrow(
          "Could not acquire 2D canvas context for QR rendering",
        );
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe("shared draw plan & SVG/Canvas parity", () => {
    type RecordedOp =
      | {
          kind: "rect";
          x: number;
          y: number;
          w: number;
          h: number;
          fill: string;
        }
      | {
          kind: "roundRect";
          x: number;
          y: number;
          w: number;
          h: number;
          rx: number;
          fill: string;
        }
      | {
          kind: "circle";
          cx: number;
          cy: number;
          r: number;
          fill: string;
        };

    const parseSvgOps = (svg: string): RecordedOp[] => {
      const ops: RecordedOp[] = [];
      const tagRe = /<(rect|circle|path)\s+([^>]+?)\/>/g;
      const num = "(-?\\d*\\.?\\d+)";
      const subCmdRe = new RegExp(
        `M${num} ${num}(?:` +
          `h${num}v${num}h-${num}z|` +
          `a${num} ${num} 0 1 0 ${num} 0a${num} ${num} 0 1 0 -${num} 0z|` +
          `h${num}a${num} ${num} 0 0 1 ${num} ${num}v${num}a${num} ${num} 0 0 1 -${num} ${num}h-${num}a${num} ${num} 0 0 1 -${num} -${num}v-${num}a${num} ${num} 0 0 1 ${num} -${num}z` +
          `)`,
        "g",
      );
      let match: RegExpExecArray | null;
      while ((match = tagRe.exec(svg)) !== null) {
        const [, tag, rawAttrs] = match;
        const attrs: Record<string, string> = {};
        const attrRe = /(\w+)="([^"]*)"/g;
        let a: RegExpExecArray | null;
        while ((a = attrRe.exec(rawAttrs)) !== null) {
          attrs[a[1]] = a[2];
        }
        if (tag === "circle") {
          ops.push({
            kind: "circle",
            cx: Number(attrs.cx),
            cy: Number(attrs.cy),
            r: Number(attrs.r),
            fill: attrs.fill,
          });
        } else if (tag === "rect") {
          if ("rx" in attrs) {
            ops.push({
              kind: "roundRect",
              x: Number(attrs.x ?? 0),
              y: Number(attrs.y ?? 0),
              w: Number(attrs.width),
              h: Number(attrs.height),
              rx: Number(attrs.rx),
              fill: attrs.fill,
            });
          } else {
            ops.push({
              kind: "rect",
              x: Number(attrs.x ?? 0),
              y: Number(attrs.y ?? 0),
              w: Number(attrs.width),
              h: Number(attrs.height),
              fill: attrs.fill,
            });
          }
        } else if (tag === "path" && attrs.d) {
          subCmdRe.lastIndex = 0;
          let sub: RegExpExecArray | null;
          while ((sub = subCmdRe.exec(attrs.d)) !== null) {
            const mx = Number(sub[1]);
            const my = Number(sub[2]);
            if (sub[3] !== undefined) {
              // Rectangle subpath: M x y h w v h h -w z
              ops.push({
                kind: "rect",
                x: mx,
                y: my,
                w: Number(sub[3]),
                h: Number(sub[4]),
                fill: attrs.fill,
              });
            } else if (sub[6] !== undefined) {
              // Circle subpath: M (cx-r) cy a r r 0 1 0 d 0 a r r 0 1 0 -d 0 z
              const r = Number(sub[6]);
              ops.push({
                kind: "circle",
                cx: mx + r,
                cy: my,
                r,
                fill: attrs.fill,
              });
            } else if (sub[12] !== undefined) {
              // Rounded rect subpath
              const sw = Number(sub[12]);
              const rx = Number(sub[13]);
              const sh = Number(sub[17]);
              ops.push({
                kind: "roundRect",
                x: mx - rx,
                y: my,
                w: sw + rx * 2,
                h: sh + rx * 2,
                rx,
                fill: attrs.fill,
              });
            }
          }
        }
      }
      return ops;
    };

    const recordCanvasOps = async (
      m: ReturnType<typeof createMatrix>,
      o: QRRenderOptions,
      px: number,
    ): Promise<RecordedOp[]> => {
      const ops: RecordedOp[] = [];
      let fillStyle = "#000000";
      let pendingArc: { cx: number; cy: number; r: number } | null = null;
      let pendingArcTo: Array<[number, number, number, number, number]> = [];

      const spyCtx = {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = v;
        },
        fillRect(x: number, y: number, w: number, h: number) {
          ops.push({ kind: "rect", x, y, w, h, fill: fillStyle });
        },
        beginPath() {
          pendingArc = null;
          pendingArcTo = [];
        },
        moveTo() {},
        arc(cx: number, cy: number, r: number) {
          pendingArc = { cx, cy, r };
        },
        arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
          pendingArcTo.push([x1, y1, x2, y2, r]);
        },
        closePath() {},
        fill() {
          if (pendingArc) {
            ops.push({
              kind: "circle",
              cx: pendingArc.cx,
              cy: pendingArc.cy,
              r: pendingArc.r,
              fill: fillStyle,
            });
          } else if (pendingArcTo.length === 4) {
            const [right, top, , bottom, rad] = pendingArcTo[0];
            const [, , left] = pendingArcTo[1];
            ops.push({
              kind: "roundRect",
              x: left,
              y: top,
              w: right - left,
              h: bottom - top,
              rx: rad,
              fill: fillStyle,
            });
          }
          pendingArc = null;
          pendingArcTo = [];
        },
      };

      const spy = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockReturnValue(spyCtx as unknown as CanvasRenderingContext2D);
      try {
        await renderCanvas(m, o, px);
      } finally {
        spy.mockRestore();
      }
      return ops;
    };

    const makeCheckerGrid = (side: number): Uint8Array => {
      const grid = new Uint8Array(side * side);
      for (let j = 0; j < side; j++) {
        for (let i = 0; i < side; i++) {
          grid[j * side + i] = (i + j) % 2;
        }
      }
      return grid;
    };

    const baseOpts: QRRenderOptions = {
      margin: 4,
      fg: "#1c1c1a",
      bg: "#f7f4e8",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "inlay",
    };

    const dotStyles: DotStyle[] = ["square", "rounded", "dots"];
    const cornerStyles: CornerStyle[] = ["square", "rounded"];
    const logoConfigs: Array<{
      name: string;
      patch: Partial<QRRenderOptions>;
    }> = [
      { name: "none", patch: { logoGrid: null, logoN: 0, logoRes: 1, logoMode: "inlay" } },
      {
        name: "inlay",
        patch: {
          logoMode: "inlay",
          logoN: 7,
          logoRes: 1,
          logoGrid: makeCheckerGrid(7),
        },
      },
      {
        name: "stitch",
        patch: {
          logoMode: "stitch",
          logoN: 7,
          logoRes: 3,
          logoGrid: makeCheckerGrid(7 * 3),
        },
      },
    ];

    const matrix = createMatrix("https://stitchcode.run/parity-check", "H");
    const px = 640;

    for (const dotStyle of dotStyles) {
      for (const cornerStyle of cornerStyles) {
        for (const logo of logoConfigs) {
          it(`maintains 1-to-1 SVG/Canvas draw-plan parity for dot=${dotStyle}, corner=${cornerStyle}, logo=${logo.name}`, async () => {
            const opts: QRRenderOptions = {
              ...baseOpts,
              dotStyle,
              cornerStyle,
              ...logo.patch,
            };
            const total = matrix.size + opts.margin * 2;
            const s = px / total;

            const svg = renderSVG(matrix, opts, px);
            const svgOps = parseSvgOps(svg);
            const canvasOps = await recordCanvasOps(matrix, opts, px);

            expect(canvasOps.length).toBe(svgOps.length);
            expect(svgOps.length).toBeGreaterThan(10);

            for (let idx = 0; idx < svgOps.length; idx++) {
              const sv = svgOps[idx];
              const cv = canvasOps[idx];
              expect(cv.kind).toBe(sv.kind);
              expect(cv.fill).toBe(sv.fill);

              if (sv.kind === "circle" && cv.kind === "circle") {
                expect(cv.cx / s).toBeCloseTo(sv.cx, 2);
                expect(cv.cy / s).toBeCloseTo(sv.cy, 2);
                expect(cv.r / s).toBeCloseTo(sv.r, 2);
              } else if (sv.kind === "roundRect" && cv.kind === "roundRect") {
                expect(cv.x / s).toBeCloseTo(sv.x, 2);
                expect(cv.y / s).toBeCloseTo(sv.y, 2);
                expect(cv.w / s).toBeCloseTo(sv.w, 2);
                expect(cv.h / s).toBeCloseTo(sv.h, 2);
                expect(cv.rx / s).toBeCloseTo(sv.rx, 2);
              } else if (sv.kind === "rect" && cv.kind === "rect") {
                expect(cv.x / s).toBeCloseTo(sv.x, 2);
                expect(cv.y / s).toBeCloseTo(sv.y, 2);

                if (idx === 0) {
                  // Stage 1: background fill — exact canvas px, no seam overlap
                  expect(sv.w).toBe(total);
                  expect(sv.h).toBe(total);
                  expect(cv.w).toBeCloseTo(px, 4);
                  expect(cv.h).toBeCloseTo(px, 4);
                } else if (sv.h < 0.5) {
                  // Stitch pass 1 halftone span: SVG adds 0.02 module overlap, Canvas adds 0.5px
                  const expectedModule = 1 / Math.max(1, Math.round(opts.logoRes));
                  expect(sv.h).toBeCloseTo(expectedModule + 0.02, 2);
                  expect(cv.w).toBeCloseTo((sv.w - 0.02) * s + 0.5, 1);
                  expect(cv.h).toBeCloseTo(expectedModule * s + 0.5, 4);
                } else if (sv.h < 0.9) {
                  // Stitch pass 2 square lattice dot (0.62×0.62): no seam overlap in either backend
                  expect(sv.w).toBeCloseTo(0.62, 2);
                  expect(sv.h).toBeCloseTo(0.62, 2);
                  expect(cv.w).toBeCloseTo(0.62 * s, 4);
                  expect(cv.h).toBeCloseTo(0.62 * s, 4);
                } else {
                  // Square module / functional / inlay horizontal run: SVG is len×1, Canvas adds 0.5px overlap
                  expect(sv.h).toBe(1);
                  expect(sv.w).toBeGreaterThanOrEqual(1);
                  expect(cv.w).toBeCloseTo(sv.w * s + 0.5, 4);
                  expect(cv.h).toBeCloseTo(s + 0.5, 4);
                }
              }
            }
          });
        }
      }
    }

    it("preserves exact finder pattern radii (2.3, 1.5, 1.05) for rounded corners and 0 for square", async () => {
      const roundedOpts: QRRenderOptions = { ...baseOpts, cornerStyle: "rounded" };
      const squareOpts: QRRenderOptions = { ...baseOpts, cornerStyle: "square" };

      const roundedOps = parseSvgOps(renderSVG(matrix, roundedOpts, px));
      const finderRounded = roundedOps.filter((op) => op.kind === "roundRect");
      expect(finderRounded).toHaveLength(9); // 3 finders × 3 concentric rings
      expect(finderRounded.map((op) => op.rx)).toEqual([
        2.3, 1.5, 1.05, 2.3, 1.5, 1.05, 2.3, 1.5, 1.05,
      ]);

      const squareOps = parseSvgOps(renderSVG(matrix, squareOpts, px));
      const finderSquare = squareOps.filter((op) => op.kind === "roundRect");
      expect(finderSquare).toHaveLength(9);
      expect(finderSquare.map((op) => op.rx)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it("skips light stitch lattice dots when bg is transparent in both SVG and Canvas", async () => {
      const opaqueStitch: QRRenderOptions = {
        ...baseOpts,
        dotStyle: "dots",
        logoMode: "stitch",
        logoN: 7,
        logoRes: 3,
        logoGrid: makeCheckerGrid(7 * 3),
        bg: "#ffffff",
      };
      const transparentStitch: QRRenderOptions = {
        ...opaqueStitch,
        bg: "transparent",
      };

      const opaqueSvgOps = parseSvgOps(renderSVG(matrix, opaqueStitch, px));
      const transparentSvgOps = parseSvgOps(renderSVG(matrix, transparentStitch, px));
      const transparentCanvasOps = await recordCanvasOps(matrix, transparentStitch, px);

      // Transparent stitch omits light data-module lattice dots
      expect(transparentSvgOps.length).toBeLessThan(opaqueSvgOps.length);
      expect(transparentCanvasOps.length).toBe(transparentSvgOps.length);

      const lightCircles = transparentSvgOps.filter(
        (op) => op.kind === "circle" && op.fill === "transparent",
      );
      expect(lightCircles).toHaveLength(0);
    });

    it("preserves SVG attribute escaping and crispEdges shape-rendering", () => {
      const escapedSvg = renderSVG(
        matrix,
        { ...baseOpts, dotStyle: "square", fg: '#000"<>', bg: "#fff&" },
        512,
      );
      expect(escapedSvg).toContain('shape-rendering="crispEdges"');
      expect(escapedSvg).toContain('fill="#000&quot;&lt;&gt;"');
      expect(escapedSvg).toContain('fill="#fff&amp;"');

      const roundedSvg = renderSVG(matrix, { ...baseOpts, dotStyle: "rounded" }, 512);
      expect(roundedSvg).not.toContain('shape-rendering="crispEdges"');
    });
  });
});
