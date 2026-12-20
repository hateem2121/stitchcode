import type { QRMatrix } from "../lib/qr";

/**
 * Rasterise a QR matrix straight into RGBA pixels — no canvas involved, so
 * decode round-trip tests run in any environment.
 */
export function matrixToImageData(
  matrix: QRMatrix,
  opts: {
    modulePx?: number;
    quiet?: number;
    fg?: [number, number, number];
    bg?: [number, number, number];
  } = {},
): ImageData {
  const { modulePx = 8, quiet = 4, fg = [28, 28, 26], bg = [255, 255, 255] } = opts;
  const total = (matrix.size + quiet * 2) * modulePx;
  const data = new Uint8ClampedArray(total * total * 4);
  for (let y = 0; y < total; y++) {
    const my = Math.floor(y / modulePx) - quiet;
    for (let x = 0; x < total; x++) {
      const mx = Math.floor(x / modulePx) - quiet;
      const dark =
        mx >= 0 && my >= 0 && mx < matrix.size && my < matrix.size && matrix.get(mx, my);
      const c = dark ? fg : bg;
      const i = (y * total + x) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  return new ImageData(data, total, total);
}

/**
 * Software rasterizer for StitchCode's generated SVG (handles <rect> and
 * <path> subpaths of M/h/v/z with nonzero or evenodd fill rules, composited
 * over `substrateBg`). Lets round-trip decode tests scan the ACTUAL SVG output
 * emitted by `renderSVG()` in pure Node/jsdom without a browser engine.
 */
export function svgToImageData(
  svg: string,
  opts: number | { scale?: number; substrateBg?: [number, number, number] } = {},
): ImageData {
  const scale = typeof opts === "number" ? opts : (opts.scale ?? 8);
  const substrate: [number, number, number] =
    typeof opts === "number" ? [255, 255, 255] : (opts.substrateBg ?? [255, 255, 255]);
  const vb = svg.match(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/);
  if (!vb) throw new Error("svgToImageData: missing viewBox");
  const vw = Number(vb[1]);
  const vh = Number(vb[2]);
  const W = Math.round(vw * scale);
  const H = Math.round(vh * scale);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = substrate[0];
    data[i * 4 + 1] = substrate[1];
    data[i * 4 + 2] = substrate[2];
    data[i * 4 + 3] = 255;
  }

  const parseColor = (hex: string): [number, number, number] | null => {
    if (!hex || hex === "transparent" || hex === "none") return null;
    const h = hex.replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(full, 16);
    if (Number.isNaN(n) || full.length !== 6) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  const paintRect = (x: number, y: number, w: number, h: number, rgb: [number, number, number]) => {
    const x0 = Math.max(0, Math.round(x * scale));
    const y0 = Math.max(0, Math.round(y * scale));
    const x1 = Math.min(W, Math.round((x + w) * scale));
    const y1 = Math.min(H, Math.round((y + h) * scale));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * W + px) * 4;
        data[idx] = rgb[0];
        data[idx + 1] = rgb[1];
        data[idx + 2] = rgb[2];
        data[idx + 3] = 255;
      }
    }
  };

  const parsePathSubpaths = (d: string): Array<Array<[number, number]>> => {
    const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g);
    if (!tokens) return [];
    const polys: Array<Array<[number, number]>> = [];
    let current: Array<[number, number]> = [];
    let cx = 0;
    let cy = 0;
    let sx = 0;
    let sy = 0;
    let i = 0;
    let cmd = "";

    const nextNum = () => Number(tokens[i++]);
    const isCmd = (t: string | undefined) => t !== undefined && /^[a-zA-Z]$/.test(t);

    while (i < tokens.length) {
      if (isCmd(tokens[i])) {
        cmd = tokens[i++];
      }
      if (cmd === "M" || cmd === "m") {
        const x = nextNum();
        const y = nextNum();
        if (current.length > 0) polys.push(current);
        cx = cmd === "M" ? x : cx + x;
        cy = cmd === "M" ? y : cy + y;
        sx = cx;
        sy = cy;
        current = [[cx, cy]];
        cmd = cmd === "M" ? "L" : "l";
      } else if (cmd === "L" || cmd === "l") {
        const x = nextNum();
        const y = nextNum();
        cx = cmd === "L" ? x : cx + x;
        cy = cmd === "L" ? y : cy + y;
        current.push([cx, cy]);
      } else if (cmd === "H" || cmd === "h") {
        const x = nextNum();
        cx = cmd === "H" ? x : cx + x;
        current.push([cx, cy]);
      } else if (cmd === "V" || cmd === "v") {
        const y = nextNum();
        cy = cmd === "V" ? y : cy + y;
        current.push([cx, cy]);
      } else if (cmd === "A" || cmd === "a") {
        const rx = nextNum();
        nextNum(); // ry (circular arcs have rx === ry)
        nextNum(); // xAxisRotation
        const largeArc = nextNum();
        const sweep = nextNum();
        const exRaw = nextNum();
        const eyRaw = nextNum();
        const x1 = cx;
        const y1 = cy;
        const x2 = cmd === "A" ? exRaw : cx + exRaw;
        const y2 = cmd === "A" ? eyRaw : cy + eyRaw;
        const dx = (x2 - x1) / 2;
        const dy = (y2 - y1) / 2;
        const dist2 = dx * dx + dy * dy;
        const dist = Math.sqrt(dist2);
        if (dist > 1e-6 && rx > 1e-6) {
          const rad = Math.max(rx, dist);
          const h = Math.sqrt(Math.max(0, rad * rad - dist2));
          const sign = largeArc !== sweep ? 1 : -1;
          const arcCx = (x1 + x2) / 2 + sign * (-dy / dist) * h;
          const arcCy = (y1 + y2) / 2 + sign * (dx / dist) * h;
          const a1 = Math.atan2(y1 - arcCy, x1 - arcCx);
          const a2 = Math.atan2(y2 - arcCy, x2 - arcCx);
          let da = a2 - a1;
          if (sweep === 1 && da <= 0) da += Math.PI * 2;
          if (sweep === 0 && da >= 0) da -= Math.PI * 2;
          const steps = Math.max(4, Math.ceil(Math.abs(da) / (Math.PI / 8)));
          for (let s = 1; s <= steps; s++) {
            const ang = a1 + (da * s) / steps;
            current.push([arcCx + rad * Math.cos(ang), arcCy + rad * Math.sin(ang)]);
          }
        } else {
          current.push([x2, y2]);
        }
        cx = x2;
        cy = y2;
      } else if (cmd === "Z" || cmd === "z") {
        if (current.length > 0) {
          polys.push(current);
          current = [];
        }
        cx = sx;
        cy = sy;
      } else {
        i++;
      }
    }
    if (current.length > 0) polys.push(current);
    return polys;
  };

  const paintPolygons = (
    polys: Array<Array<[number, number]>>,
    rgb: [number, number, number],
    evenOdd: boolean,
  ) => {
    if (polys.length === 0) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const poly of polys) {
      for (const [, py] of poly) {
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
    const y0 = Math.max(0, Math.floor(minY * scale));
    const y1 = Math.min(H, Math.ceil(maxY * scale));
    for (let py = y0; py < y1; py++) {
      const uy = (py + 0.5) / scale;
      const crossings: Array<{ x: number; dir: number }> = [];
      for (const poly of polys) {
        const n = poly.length;
        if (n < 3) continue;
        for (let i = 0; i < n; i++) {
          const [x1, y1_] = poly[i];
          const [x2, y2_] = poly[(i + 1) % n];
          if ((y1_ <= uy && y2_ > uy) || (y2_ <= uy && y1_ > uy)) {
            const t = (uy - y1_) / (y2_ - y1_);
            crossings.push({ x: x1 + t * (x2 - x1), dir: y2_ > y1_ ? 1 : -1 });
          }
        }
      }
      if (crossings.length < 2) continue;
      crossings.sort((a, b) => a.x - b.x);
      if (evenOdd) {
        for (let k = 0; k + 1 < crossings.length; k += 2) {
          const xStart = Math.max(0, Math.floor(crossings[k].x * scale));
          const xEnd = Math.min(W, Math.ceil(crossings[k + 1].x * scale));
          for (let px = xStart; px < xEnd; px++) {
            const ux = (px + 0.5) / scale;
            if (ux >= crossings[k].x && ux < crossings[k + 1].x) {
              const idx = (py * W + px) * 4;
              data[idx] = rgb[0];
              data[idx + 1] = rgb[1];
              data[idx + 2] = rgb[2];
              data[idx + 3] = 255;
            }
          }
        }
      } else {
        let winding = 0;
        for (let k = 0; k + 1 < crossings.length; k++) {
          winding += crossings[k].dir;
          if (winding !== 0) {
            const xStart = Math.max(0, Math.floor(crossings[k].x * scale));
            const xEnd = Math.min(W, Math.ceil(crossings[k + 1].x * scale));
            for (let px = xStart; px < xEnd; px++) {
              const ux = (px + 0.5) / scale;
              if (ux >= crossings[k].x && ux < crossings[k + 1].x) {
                const idx = (py * W + px) * 4;
                data[idx] = rgb[0];
                data[idx + 1] = rgb[1];
                data[idx + 2] = rgb[2];
                data[idx + 3] = 255;
              }
            }
          }
        }
      }
    }
  };

  const tokenRe = /<(rect|path)\s+([^>]*?)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(svg)) !== null) {
    const tag = m[1];
    const attrs = m[2];
    const fillMatch = attrs.match(/fill="([^"]+)"/);
    const rgb = parseColor(fillMatch?.[1] ?? "");
    if (!rgb) continue;

    if (tag === "rect") {
      const x = Number(attrs.match(/\bx="([^"]+)"/)?.[1] ?? 0);
      const y = Number(attrs.match(/\by="([^"]+)"/)?.[1] ?? 0);
      const w = Number(attrs.match(/\bwidth="([^"]+)"/)?.[1] ?? 0);
      const h = Number(attrs.match(/\bheight="([^"]+)"/)?.[1] ?? 0);
      paintRect(x, y, w, h, rgb);
    } else if (tag === "path") {
      const d = attrs.match(/\bd="([^"]+)"/)?.[1] ?? "";
      const evenOdd = /fill-rule="evenodd"/.test(attrs);
      const polys = parsePathSubpaths(d);
      if (!evenOdd) {
        for (const poly of polys) paintPolygons([poly], rgb, false);
      } else {
        paintPolygons(polys, rgb, true);
      }
    }
  }

  return new ImageData(data, W, H);
}
