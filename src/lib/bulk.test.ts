import { describe, it, expect, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import {
  BULK_MAX_ROWS,
  allocateUniqueFilename,
  autoMapColumns,
  exportBulkZip,
  rowsFromCsv,
  rowsFromPastedList,
  sanitizeFilename,
  validateBulkRows,
} from "./bulk";
import { parseCsv } from "./csv";
import { DEFAULT_STYLE } from "./style";
import type { QRRenderOptions } from "./qr";

describe("Bulk parsing, column mapping, and validation", () => {
  it("auto-maps URL and filename columns from CSV headers", () => {
    const map = autoMapColumns(["Attendee Name", "Link", "Filename"], "url");
    expect(map.primary).toBe(1);
    expect(map.filename).toBe(2);
  });

  it("validates 100 rows in well under 1 second and flags malformed URLs & over-capacity rows", () => {
    const lines: string[] = [];
    for (let i = 1; i <= 98; i++) {
      lines.push(`https://example.com/item-${i}`);
    }
    lines.push("javascript:alert(1)"); // invalid scheme
    lines.push(`https://example.com/${"a".repeat(1400)}`); // exceeds EC H capacity (1273 bytes)

    const t0 = performance.now();
    const parsed = rowsFromPastedList(lines.join("\n"), "url");
    const validatedH = validateBulkRows(parsed.rows, "url", "H");
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(1000);
    expect(validatedH).toHaveLength(100);
    expect(validatedH.filter((r) => r.valid)).toHaveLength(98);
    expect(validatedH[98].valid).toBe(false);
    expect(validatedH[98].errors[0]).toMatch(/http/i);
    expect(validatedH[99].valid).toBe(false);
    expect(validatedH[99].errors[0]).toMatch(/maximum capacity/i);

    // Same over-capacity row fits at EC L (2953 bytes)
    const validatedL = validateBulkRows(parsed.rows, "url", "L");
    expect(validatedL[99].valid).toBe(true);
  });

  it("caps batch size at BULK_MAX_ROWS (250) and reports truncated count", () => {
    const lines = Array.from({ length: 275 }, (_, i) => `https://example.com/${i + 1}`).join("\n");
    const res = rowsFromPastedList(lines, "url");
    expect(res.rows).toHaveLength(BULK_MAX_ROWS);
    expect(res.totalCount).toBe(275);
    expect(res.truncatedCount).toBe(25);
  });

  it("maps multi-field CSV rows (wifi) and validates missing password", () => {
    const parsed = parseCsv("ssid,password,encryption,filename\nStudio-WiFi,,WPA,wifi-1\nOpen-Net,,nopass,wifi-2");
    const map = autoMapColumns(parsed[0], "wifi");
    const { rows } = rowsFromCsv(parsed.slice(1), "wifi", map);
    const validated = validateBulkRows(rows, "wifi", "Q");
    expect(validated[0].valid).toBe(false);
    expect(validated[0].errors[0]).toMatch(/Password required/i);
    expect(validated[1].valid).toBe(true);
    expect(validated[1].label).toBe("wifi-2");
  });
});

describe("Filename sanitization and collision deduplication", () => {
  it("strips path traversal, separators, control chars, and Windows reserved names", () => {
    expect(sanitizeFilename("../../etc/passwd", "qr-001")).toBe("etc-passwd");
    expect(sanitizeFilename("folder\\sub/badge.png", "qr-001")).toBe("folder-sub-badge");
    expect(sanitizeFilename("CON", "qr-001")).toBe("qr-CON");
    expect(sanitizeFilename("   ...///   ", "qr-001")).toBe("qr-001");
  });

  it("deduplicates filename collisions case-insensitively and avoids manifest.csv", () => {
    const used = new Set<string>(["manifest.csv"]);
    expect(allocateUniqueFilename("badge", "png", used)).toBe("badge.png");
    expect(allocateUniqueFilename("Badge", "png", used)).toBe("Badge-2.png");
    expect(allocateUniqueFilename("badge", "png", used)).toBe("badge-3.png");
    expect(allocateUniqueFilename("manifest", "svg", used)).toBe("qr-manifest.svg");
  });
});

describe("Chunked ZIP export", () => {
  it("exports a 100-row SVG batch with stitched logo, caches logoToGrid by matrix.size, enforces 4-module quiet zone, and includes manifest.csv", async () => {
    const lines = Array.from({ length: 100 }, (_, i) => `https://example.com/badge-${String(i + 1).padStart(3, "0")}`);
    const { rows } = rowsFromPastedList(lines.join("\n"), "url");
    const validated = validateBulkRows(rows, "url", "Q");

    const logoToGridMock = vi.fn(async (_src: string, n: number) => new Uint8Array(n * n * 9));
    const yieldMock = vi.fn(async () => {});
    const seenMargins: number[] = [];

    const result = await exportBulkZip({
      rows: validated,
      type: "url",
      style: {
        ...DEFAULT_STYLE,
        margin: 1, // deliberately below ISO 18004 floor of 4
        logo: "data:image/png;base64,iVBORw0KGgo=",
        logoMode: "stitch",
      },
      format: "svg",
      chunkSize: 5,
      deps: {
        logoToGrid: logoToGridMock,
        yieldSlice: yieldMock,
        renderSVG: (m, o: QRRenderOptions, px) => {
          seenMargins.push(o.margin);
          return `<svg width="${px}" data-size="${m.size}" data-margin="${o.margin}"></svg>`;
        },
      },
    });

    expect(result.exportedCount).toBe(100);
    expect(result.errorCount).toBe(0);
    expect(result.skippedCount).toBe(0);

    // All 100 URLs have identical length → identical matrix.size → logoToGrid called ONLY ONCE!
    expect(logoToGridMock).toHaveBeenCalledTimes(1);

    // Every exported item enforced the 4-module quiet zone floor
    expect(seenMargins).toHaveLength(100);
    expect(seenMargins.every((m) => m >= 4)).toBe(true);

    // Yielded between chunks (19 chunk yields + 1 packaging yield = 20)
    expect(yieldMock.mock.calls.length).toBeGreaterThanOrEqual(20);

    // Unzip and inspect contents
    const zipBytes = new Uint8Array(await result.blob.arrayBuffer());
    const entries = unzipSync(zipBytes);
    const names = Object.keys(entries);
    expect(names).toHaveLength(101); // 100 SVGs + manifest.csv
    expect(entries["manifest.csv"]).toBeDefined();

    const manifestRows = parseCsv(strFromU8(entries["manifest.csv"]));
    expect(manifestRows[0]).toEqual(["row", "filename", "payload", "status"]);
    expect(manifestRows).toHaveLength(101);
    expect(manifestRows[1][3]).toBe("exported");
  });

  it("exports mixed valid, skipped, and invalid rows cleanly in PNG mode with manifest.csv statuses", async () => {
    const csv = [
      "url,filename",
      "https://example.com/a,dup",
      "https://example.com/b,dup",
      "javascript:bad,invalid-row",
      "https://example.com/c,skip-me",
    ].join("\n");
    const parsed = parseCsv(csv);
    const map = autoMapColumns(parsed[0], "url");
    const { rows } = rowsFromCsv(parsed.slice(1), "url", map);
    rows[3].skipped = true;
    const validated = validateBulkRows(rows, "url", "Q");

    const fakePngBytes = new Uint8Array([137, 80, 78, 71]);
    const result = await exportBulkZip({
      rows: validated,
      type: "url",
      style: DEFAULT_STYLE,
      format: "png",
      deps: {
        renderCanvas: vi.fn(async () => ({}) as HTMLCanvasElement),
        canvasToBlob: vi.fn(async () => new Blob([fakePngBytes], { type: "image/png" })),
        yieldSlice: async () => {},
      },
    });

    expect(result.exportedCount).toBe(2);
    expect(result.errorCount).toBe(1);
    expect(result.skippedCount).toBe(1);

    const entries = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
    expect(Object.keys(entries).sort()).toEqual(["dup-2.png", "dup.png", "manifest.csv"]);

    const manifest = parseCsv(strFromU8(entries["manifest.csv"]));
    expect(manifest).toEqual([
      ["row", "filename", "payload", "status"],
      ["1", "dup.png", "https://example.com/a", "exported"],
      ["2", "dup-2.png", "https://example.com/b", "exported"],
      ["3", "", "", "error: URLs start with http:// or https://"],
      ["4", "", "https://example.com/c", "skipped"],
    ]);
  });

  it("supports mid-run cancellation via AbortController", async () => {
    const lines = Array.from({ length: 20 }, (_, i) => `https://example.com/${i + 1}`);
    const { rows } = rowsFromPastedList(lines.join("\n"), "url");
    const validated = validateBulkRows(rows, "url", "Q");

    const controller = new AbortController();
    let rendered = 0;

    await expect(
      exportBulkZip({
        rows: validated,
        type: "url",
        style: DEFAULT_STYLE,
        format: "svg",
        chunkSize: 5,
        signal: controller.signal,
        onProgress: (p) => {
          if (p.completed >= 5) controller.abort();
        },
        deps: {
          renderSVG: () => {
            rendered += 1;
            return "<svg></svg>";
          },
          yieldSlice: async () => {},
        },
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(rendered).toBe(5);
  });
});
