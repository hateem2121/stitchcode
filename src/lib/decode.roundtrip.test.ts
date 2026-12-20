import { describe, it, expect } from "vitest";
import { decodeQR } from "./decode";
import { createMatrix, logoRegionModules, renderSVG, type ECLevel, type QRRenderOptions } from "./qr";
import { matrixToImageData, svgToImageData } from "../test/raster";

describe("decode round-trip (render → scan)", () => {
  const cases: Array<[string, ECLevel]> = [
    ["https://stitchcode.run", "L"],
    ["https://stitchcode.run", "H"],
    ["WIFI:T:WPA;S:factory-floor;P:warp-and-weft-2026;;", "Q"],
    ["BEGIN:VCARD\\nVERSION:3.0\\nFN:Hateem Jamshaid\\nEND:VCARD", "M"],
    ["Hello world — StitchCode round-trip with punctuation, accents (éàü) and a longer payload to push the version up a little.", "H"],
  ];

  for (const [payload, ec] of cases) {
    it(`decodes its own ${ec}-level code: ${payload.slice(0, 40)}${payload.length > 40 ? "…" : ""}`, async () => {
      const matrix = createMatrix(payload, ec);
      const decoded = await decodeQR(matrixToImageData(matrix));
      expect(decoded).toBe(payload);
    });
  }

  it("decodes an inverted (light-on-dark) export via the polarity retry", async () => {
    const payload = "https://stitchcode.run/inverted";
    const matrix = createMatrix(payload, "M");
    const decoded = await decodeQR(
      matrixToImageData(matrix, { fg: [247, 244, 232], bg: [26, 26, 24] }),
    );
    expect(decoded).toBe(payload);
  });

  it("decodes at a small module size (4px, near the practical scan floor)", async () => {
    const payload = "small-modules";
    const matrix = createMatrix(payload, "H");
    const decoded = await decodeQR(matrixToImageData(matrix, { modulePx: 4 }));
    expect(decoded).toBe(payload);
  });

  it("still returns null for blank pixels", async () => {
    const blank = new ImageData(120, 120);
    expect(await decodeQR(blank)).toBeNull();
  });

  it("decodes compact SVG with ISO 15415:2024 dotGain=0.08 compensation", async () => {
    const payload = "https://stitchcode.run/dot-gain-test";
    const m = createMatrix(payload, "H");
    const opts: QRRenderOptions = {
      margin: 4,
      fg: "#1c1c1a",
      bg: "#ffffff",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "stitch",
      dotGain: 0.08,
    };
    const svg = renderSVG(m, opts, 512);
    expect(await decodeQR(svgToImageData(svg, { scale: 10 }))).toBe(payload);
  });

  it("decodes transparent-background Stitch SVG with worst-case all-dark logo composited over light substrate", async () => {
    const payload = "https://stitchcode.run/transparent-stitch";
    const m = createMatrix(payload, "H");
    const logoN = logoRegionModules(m.size, 0.7);
    const N = logoN * 3;
    const allDark = new Uint8Array(N * N).fill(1);
    const opts: QRRenderOptions = {
      margin: 4,
      fg: "#1c1c1a",
      bg: "transparent",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: allDark,
      logoN,
      logoRes: 3,
      logoMode: "stitch",
    };
    const svg = renderSVG(m, opts, 512);
    expect(await decodeQR(svgToImageData(svg, { scale: 12, substrateBg: [239, 235, 224] }))).toBe(payload);
  });

  it("decodes a bottom CTA-framed QR code cleanly (quiet zone preserved)", async () => {
    const payload = "https://id.runapparel.com/01/09506000134352";
    const m = createMatrix(payload, "H");
    const opts: QRRenderOptions = {
      margin: 4,
      fg: "#1c1c1a",
      bg: "#ffffff",
      dotStyle: "square",
      cornerStyle: "square",
      logoGrid: null,
      logoN: 0,
      logoRes: 1,
      logoMode: "stitch",
      frameStyle: "bottom",
      frameText: "SCAN ME",
    };
    const svg = renderSVG(m, opts, 512);
    expect(await decodeQR(svgToImageData(svg, { scale: 10 }))).toBe(payload);
  });

  for (const [label, payloadLen, expectedVer] of [
    ["V10", 120, 10],
    ["V20", 440, 20],
  ] as const) {
    it(`decodes a full-bleed stitched ${label} SVG rendered by renderSVG`, async () => {
      const payload = `https://stitchcode.run/${label.toLowerCase()}/` + "x".repeat(payloadLen);
      const matrix = createMatrix(payload, "Q");
      expect(matrix.version).toBe(expectedVer);

      const logoN = logoRegionModules(matrix.size, 1.0);
      const logoRes = 3;
      const N = logoN * logoRes;
      const logoGrid = new Uint8Array(N * N);
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          logoGrid[j * N + i] = (i + j) % 2 === 0 ? 1 : 0;
        }
      }

      const svg = renderSVG(
        matrix,
        {
          margin: 4,
          fg: "#1c1c1a",
          bg: "#ffffff",
          dotStyle: "square",
          cornerStyle: "square",
          logoGrid,
          logoN,
          logoRes,
          logoMode: "stitch",
        },
        560,
      );

      const decoded = await decodeQR(svgToImageData(svg, 6));
      expect(decoded).toBe(payload);
    });
  }

  for (const dotStyle of [
    "square",
    "rounded",
    "dots",
    "classy",
    "diamond",
    "extra-rounded",
    "bars",
  ] as const) {
    it(`round-trip decodes dotStyle=${dotStyle} rendered by renderSVG`, async () => {
      const payload = `https://stitchcode.run/dot/${dotStyle}`;
      const matrix = createMatrix(payload, "Q");
      const svg = renderSVG(
        matrix,
        {
          margin: 4,
          fg: "#1c1c1a",
          bg: "#ffffff",
          dotStyle,
          eyeFrameStyle: "square",
          eyeBallStyle: "square",
          logoGrid: null,
          logoN: 0,
          logoRes: 1,
          logoMode: "stitch",
        },
        512,
      );
      const decoded = await decodeQR(svgToImageData(svg, { scale: 12 }));
      expect(decoded).toBe(payload);
    });
  }

  for (const pairing of [
    { dotStyle: "dots" as const, eyeFrameStyle: "leaf" as const, eyeBallStyle: "dot" as const, dotGain: 0 },
    { dotStyle: "classy" as const, eyeFrameStyle: "leaf" as const, eyeBallStyle: "dot" as const, dotGain: 0 },
    { dotStyle: "diamond" as const, eyeFrameStyle: "circle" as const, eyeBallStyle: "diamond" as const, dotGain: 0 },
    { dotStyle: "extra-rounded" as const, eyeFrameStyle: "extra-rounded" as const, eyeBallStyle: "leaf" as const, dotGain: 0.06 },
    { dotStyle: "bars" as const, eyeFrameStyle: "rounded" as const, eyeBallStyle: "rounded" as const, dotGain: 0.06 },
  ]) {
    it(`round-trip decodes dot=${pairing.dotStyle}, frame=${pairing.eyeFrameStyle}, ball=${pairing.eyeBallStyle}, gain=${pairing.dotGain}`, async () => {
      const payload = `https://stitchcode.run/eye/${pairing.dotStyle}-${pairing.eyeFrameStyle}-${pairing.eyeBallStyle}`;
      const matrix = createMatrix(payload, "Q");
      const svg = renderSVG(
        matrix,
        {
          margin: 4,
          fg: "#1c1c1a",
          bg: "#ffffff",
          dotStyle: pairing.dotStyle,
          eyeFrameStyle: pairing.eyeFrameStyle,
          eyeBallStyle: pairing.eyeBallStyle,
          dotGain: pairing.dotGain,
          logoGrid: null,
          logoN: 0,
          logoRes: 1,
          logoMode: "stitch",
        },
        512,
      );
      const decoded = await decodeQR(svgToImageData(svg, { scale: 12 }));
      expect(decoded).toBe(payload);
    });
  }
});
