import { describe, it, expect } from "vitest";
import { decodeQR } from "./decode";
import { buildPayload, DEFAULT_FORMS } from "./payloads";
import { createMatrix, logoRegionModules, renderSVG, type ECLevel } from "./qr";
import { matrixToImageData, svgToImageData } from "../test/raster";

describe("decode round-trip (render → scan)", () => {
  const cases: Array<[string, ECLevel]> = [
    ["https://stitchcode.run", "L"],
    ["https://stitchcode.run", "H"],
    ["WIFI:T:WPA;S:factory-floor;P:warp-and-weft-2026;;", "Q"],
    ["BEGIN:VCARD\\nVERSION:3.0\\nFN:Hateem Jamshaid\\nEND:VCARD", "M"],
    ["Hello world — StitchCode round-trip with punctuation, accents (éàü) and a longer payload to push the version up a little.", "H"],
    [
      buildPayload("event", {
        ...DEFAULT_FORMS,
        event: {
          title: "StitchCode Launch Party",
          location: "Maker Hall, Room 4",
          description: "Live demos, snacks, and print tests.",
          start: "2026-07-18T18:00",
          end: "2026-07-18T21:00",
          allDay: false,
        },
      }),
      "M",
    ],
    [
      buildPayload("location", {
        ...DEFAULT_FORMS,
        location: { lat: "37.7749", lng: "-122.4194", label: "Civic Center Plaza", format: "geo" },
      }),
      "M",
    ],
    [
      buildPayload("location", {
        ...DEFAULT_FORMS,
        location: { lat: "37.7749", lng: "-122.4194", label: "Civic Center Plaza", format: "maps" },
      }),
      "M",
    ],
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
          ec: "Q",
          margin: 4,
          fg: "#1c1c1a",
          bg: "#ffffff",
          dotStyle: "square",
          cornerStyle: "square",
          logoGrid,
          logoN,
          logoRes,
          logoMode: "stitch",
          logoScale: 1.0,
        },
        560,
      );

      const decoded = await decodeQR(svgToImageData(svg, 6));
      expect(decoded).toBe(payload);
    });
  }
});
