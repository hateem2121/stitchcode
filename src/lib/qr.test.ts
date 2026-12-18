import { describe, it, expect, vi } from "vitest";
import DOMPurify from "dompurify";
import {
  createMatrix,
  logoRegionModules,
  luminance,
  contrastRatio,
  renderSVG,
  renderCanvas,
  type DotStyle,
  type CornerStyle,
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

  describe("shared draw plan & SVG/Canvas parity", () => {
    type RecordedOp =
      | {
          kind: "rect";
          x: number;
          y: number;
          w: number;
          h: number;
          fill: string;
          cutout?: boolean;
        }
      | {
          kind: "roundRect";
          x: number;
          y: number;
          w: number;
          h: number;
          rx: number;
          fill: string;
          cutout?: boolean;
        }
      | {
          kind: "circle";
          cx: number;
          cy: number;
          r: number;
          fill: string;
          cutout?: boolean;
        }
      | {
          kind: "finder";
          fill: string;
          rings: Array<{ x: number; y: number; w: number; h: number; rx: number }>;
        };

    const parseSvgOps = (svg: string): RecordedOp[] => {
      const ops: RecordedOp[] = [];
      // Separate mask definitions from visible SVG elements so we can map
      // <g mask="url(#id)"> back to halftone + cutout ops in draw order.
      const maskCutouts = new Map<string, string>();
      const maskRe = /<defs><mask id="([^"]+)"[^>]*><rect[^>]*\/><path d="([^"]+)" fill="#000000"\/><\/mask><\/defs>/g;
      let mMatch: RegExpExecArray | null;
      while ((mMatch = maskRe.exec(svg)) !== null) {
        maskCutouts.set(mMatch[1], mMatch[2]);
      }
      const visibleSvg = svg.replace(maskRe, "");

      const num = "(-?\\d*\\.?\\d+)";
      const subCmdRe = new RegExp(
        `M${num} ${num}(?:` +
          `h${num}v${num}h-${num}z|` +
          `a${num} ${num} 0 1 0 ${num} 0a${num} ${num} 0 1 0 -${num} 0z|` +
          `h${num}a${num} ${num} 0 0 1 ${num} ${num}v${num}a${num} ${num} 0 0 1 -${num} ${num}h-${num}a${num} ${num} 0 0 1 -${num} -${num}v-${num}a${num} ${num} 0 0 1 ${num} -${num}z|` +
          `H${num}A${num} ${num} 0 0 1 ${num} ${num}V${num}A${num} ${num} 0 0 1 ${num} ${num}H${num}A${num} ${num} 0 0 1 ${num} ${num}V${num}A${num} ${num} 0 0 1 ${num} ${num}z` +
          `)`,
        "g",
      );

      const parsePathSubs = (d: string, fill: string, cutout = false): RecordedOp[] => {
        const res: RecordedOp[] = [];
        subCmdRe.lastIndex = 0;
        let sub: RegExpExecArray | null;
        while ((sub = subCmdRe.exec(d)) !== null) {
          const mx = Number(sub[1]);
          const my = Number(sub[2]);
          if (sub[3] !== undefined) {
            res.push({
              kind: "rect",
              x: mx,
              y: my,
              w: Number(sub[3]),
              h: Number(sub[4]),
              fill,
              ...(cutout ? { cutout: true } : {}),
            });
          } else if (sub[6] !== undefined) {
            const r = Number(sub[6]);
            res.push({
              kind: "circle",
              cx: mx + r,
              cy: my,
              r,
              fill,
              ...(cutout ? { cutout: true } : {}),
            });
          } else if (sub[12] !== undefined) {
            const sw = Number(sub[12]);
            const rx = Number(sub[13]);
            const sh = Number(sub[17]);
            res.push({
              kind: "roundRect",
              x: mx - rx,
              y: my,
              w: sw + rx * 2,
              h: sh + rx * 2,
              rx,
              fill,
              ...(cutout ? { cutout: true } : {}),
            });
          } else if (sub[32] !== undefined) {
            // Absolute roundedRectPath: M(x+r) y H(x+w-r) A r r 0 0 1 (x+w) (y+r) V(y+h-r) A r r 0 0 1 (x+w-r) (y+h) ...
            const rx = Number(sub[33]);
            const xRight = Number(sub[35]);
            const yBottom = Number(sub[41]);
            const xLeft = mx - rx;
            const yTop = my;
            res.push({
              kind: "roundRect",
              x: xLeft,
              y: yTop,
              w: xRight - xLeft,
              h: yBottom - yTop,
              rx,
              fill,
              ...(cutout ? { cutout: true } : {}),
            });
          }
        }
        return res;
      };

      const tokenRe = /<g mask="url\(#([^"]+)\)">|<\/g>|<(rect|circle|path)\s+([^>]+?)\/>/g;
      let activeMaskId: string | null = null;
      let match: RegExpExecArray | null;
      while ((match = tokenRe.exec(visibleSvg)) !== null) {
        if (match[1] !== undefined) {
          activeMaskId = match[1];
          continue;
        }
        if (match[0] === "</g>") {
          if (activeMaskId && maskCutouts.has(activeMaskId)) {
            ops.push(...parsePathSubs(maskCutouts.get(activeMaskId)!, "#000000", true));
          }
          activeMaskId = null;
          continue;
        }
        const tag = match[2];
        const rawAttrs = match[3];
        const attrs: Record<string, string> = {};
        const attrRe = /([\w-]+)="([^"]*)"/g;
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
          const parsed = parsePathSubs(attrs.d, attrs.fill);
          if (attrs["fill-rule"] === "evenodd") {
            const rings = parsed.map((p) =>
              p.kind === "roundRect"
                ? { x: p.x, y: p.y, w: p.w, h: p.h, rx: p.rx }
                : p.kind === "rect"
                  ? { x: p.x, y: p.y, w: p.w, h: p.h, rx: 0 }
                  : { x: 0, y: 0, w: 0, h: 0, rx: 0 },
            );
            ops.push({ kind: "finder", fill: attrs.fill, rings });
          } else {
            ops.push(...parsed);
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
      let compositeOp = "source-over";
      const compositeStack: string[] = [];
      let pendingArc: { cx: number; cy: number; r: number } | null = null;
      let pendingArcTo: Array<[number, number, number, number, number]> = [];
      let pendingRects: Array<{ x: number; y: number; w: number; h: number }> = [];

      const spyCtx = {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(v: string) {
          fillStyle = v;
        },
        get globalCompositeOperation() {
          return compositeOp;
        },
        set globalCompositeOperation(v: string) {
          compositeOp = v;
        },
        save() {
          compositeStack.push(compositeOp);
        },
        restore() {
          compositeOp = compositeStack.pop() ?? "source-over";
        },
        fillRect(x: number, y: number, w: number, h: number) {
          const cutout = compositeOp === "destination-out";
          ops.push({ kind: "rect", x, y, w, h, fill: fillStyle, ...(cutout ? { cutout: true } : {}) });
        },
        rect(x: number, y: number, w: number, h: number) {
          pendingRects.push({ x, y, w, h });
        },
        beginPath() {
          pendingArc = null;
          pendingArcTo = [];
          pendingRects = [];
        },
        moveTo() {},
        arc(cx: number, cy: number, r: number) {
          pendingArc = { cx, cy, r };
        },
        arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
          pendingArcTo.push([x1, y1, x2, y2, r]);
        },
        closePath() {},
        fill(rule?: string) {
          const cutout = compositeOp === "destination-out";
          if (rule === "evenodd") {
            const rings: Array<{ x: number; y: number; w: number; h: number; rx: number }> = [];
            if (pendingRects.length > 0) {
              for (const r of pendingRects) {
                rings.push({ x: r.x, y: r.y, w: r.w, h: r.h, rx: 0 });
              }
            } else {
              for (let i = 0; i + 3 < pendingArcTo.length; i += 4) {
                const [right, top, , bottom, rad] = pendingArcTo[i];
                const [, , left] = pendingArcTo[i + 1];
                rings.push({ x: left, y: top, w: right - left, h: bottom - top, rx: rad });
              }
            }
            ops.push({ kind: "finder", fill: fillStyle, rings });
          } else if (pendingArc) {
            ops.push({
              kind: "circle",
              cx: pendingArc.cx,
              cy: pendingArc.cy,
              r: pendingArc.r,
              fill: fillStyle,
              ...(cutout ? { cutout: true } : {}),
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
              ...(cutout ? { cutout: true } : {}),
            });
          }
          pendingArc = null;
          pendingArcTo = [];
          pendingRects = [];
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

              if (sv.kind === "finder" && cv.kind === "finder") {
                expect(cv.rings.length).toBe(sv.rings.length);
                for (let r = 0; r < sv.rings.length; r++) {
                  expect(cv.rings[r].x / s).toBeCloseTo(sv.rings[r].x, 2);
                  expect(cv.rings[r].y / s).toBeCloseTo(sv.rings[r].y, 2);
                  expect(cv.rings[r].w / s).toBeCloseTo(sv.rings[r].w, 2);
                  expect(cv.rings[r].h / s).toBeCloseTo(sv.rings[r].h, 2);
                  expect(cv.rings[r].rx / s).toBeCloseTo(sv.rings[r].rx, 2);
                }
              } else if (sv.kind === "circle" && cv.kind === "circle") {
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
      const finderRounded = roundedOps.filter(
        (op): op is Extract<RecordedOp, { kind: "finder" }> => op.kind === "finder",
      );
      expect(finderRounded).toHaveLength(3); // 3 finders × 3 concentric rings
      expect(finderRounded.flatMap((op) => op.rings.map((r) => r.rx))).toEqual([
        2.3, 1.5, 1.05, 2.3, 1.5, 1.05, 2.3, 1.5, 1.05,
      ]);

      const squareOps = parseSvgOps(renderSVG(matrix, squareOpts, px));
      const finderSquare = squareOps.filter(
        (op): op is Extract<RecordedOp, { kind: "finder" }> => op.kind === "finder",
      );
      expect(finderSquare).toHaveLength(3);
      expect(finderSquare.flatMap((op) => op.rings.map((r) => r.rx))).toEqual([
        0, 0, 0, 0, 0, 0, 0, 0, 0,
      ]);
    });

    it("cuts out light stitch lattice dots with 1-to-1 SVG/Canvas parity when bg is transparent", async () => {
      const transparentStitch: QRRenderOptions = {
        ...baseOpts,
        dotStyle: "dots",
        logoMode: "stitch",
        logoN: 7,
        logoRes: 3,
        logoGrid: makeCheckerGrid(7 * 3),
        bg: "transparent",
      };

      const transparentSvgOps = parseSvgOps(renderSVG(matrix, transparentStitch, px));
      const transparentCanvasOps = await recordCanvasOps(matrix, transparentStitch, px);

      expect(transparentCanvasOps.length).toBe(transparentSvgOps.length);

      const svgCutouts = transparentSvgOps.filter(
        (op) => op.kind === "circle" && op.cutout === true,
      );
      const canvasCutouts = transparentCanvasOps.filter(
        (op) => op.kind === "circle" && op.cutout === true,
      );
      expect(svgCutouts.length).toBeGreaterThan(0);
      expect(canvasCutouts.length).toBe(svgCutouts.length);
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
