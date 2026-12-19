import { describe, it, expect, vi } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { DEFAULT_STYLE } from "./style";
import * as decodeMod from "./decode";
import {
  BATCH_MAX_ROWS,
  applyBatchCaptionStyle,
  parseBatchTable,
  resolveBatchSample,
  sanitizeFilename,
  generateBatchZip,
  type BatchMapping,
} from "./batch";

describe("batch.ts", () => {
  it("parses RFC 4180 CSV with quoted commas, escaped quotes, CRLF, and auto-detects TSV", () => {
    const csv = 'sku,url,caption\r\n"TEE, 01","https://example.com/a","Say ""Hi"""\r\nTEE-02,https://example.com/b,Scan';
    const parsed = parseBatchTable(csv, true);
    expect(parsed.delimiter).toBe(",");
    expect(parsed.headers).toEqual(["sku", "url", "caption"]);
    expect(parsed.rows).toEqual([
      ["TEE, 01", "https://example.com/a", 'Say "Hi"'],
      ["TEE-02", "https://example.com/b", "Scan"],
    ]);
    expect(parsed.totalRowCount).toBe(2);
    expect(parsed.truncated).toBe(false);

    // 1-row header-only CSV yields 0 data rows
    const headerOnly = parseBatchTable("sku,url", true);
    expect(headerOnly.headers).toEqual(["sku", "url"]);
    expect(headerOnly.rows).toEqual([]);
    expect(headerOnly.totalRowCount).toBe(0);
    expect(headerOnly.truncated).toBe(false);

    // > BATCH_MAX_ROWS flags truncation honestly
    const many = ["sku,url", ...Array.from({ length: BATCH_MAX_ROWS + 5 }, (_, i) => `S${i},https://example.com/${i}`)].join("\n");
    const parsedMany = parseBatchTable(many, true);
    expect(parsedMany.rows).toHaveLength(BATCH_MAX_ROWS);
    expect(parsedMany.totalRowCount).toBe(BATCH_MAX_ROWS + 5);
    expect(parsedMany.truncated).toBe(true);

    const tsv = "sku\turl\nA1\thttps://example.com/1\nA2\thttps://example.com/2";
    const parsedTsv = parseBatchTable(tsv, true);
    expect(parsedTsv.delimiter).toBe("\t");
    expect(parsedTsv.rows).toHaveLength(2);
  });

  it("sanitizes path-traversal, Windows reserved names, and deduplicates case-insensitive + pre-suffixed collisions without overwriting", async () => {
    expect(sanitizeFilename("../../etc/passwd", 1)).toBe("etc-passwd");
    expect(sanitizeFilename("   ...   ", 3)).toBe("qr-003");
    expect(sanitizeFilename("SKU\u0000 01/A", 2)).toBe("SKU-01-A");
    expect(sanitizeFilename("CON", 4)).not.toMatch(/^con$/i);

    const rows = [
      ["tag", "https://example.com/1"],
      ["tag", "https://example.com/2"],
      ["tag-2", "https://example.com/3"],
      ["Tag", "https://example.com/4"],
      ["../../evil", "=CMD|' /C calc'!A0"],
    ];
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    const names = results.map((r) => r.filename);
    // Every emitted filename must be unique case-insensitively — no silent overwrite!
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(5);
    const entries = unzipSync(zip);
    // 5 SVGs + manifest.csv = 6 entries
    expect(Object.keys(entries)).toHaveLength(6);
    // Manifest escapes formula-leading CSV payload cells so Excel cannot execute them
    const manifest = strFromU8(entries["manifest.csv"]);
    expect(manifest).toContain(`"'=CMD|' /C calc'!A0"`);
  });

  it("isolates invalid/over-capacity rows without aborting valid rows and outputs valid PDF/SVG ZIP", async () => {
    const rows = [
      ["ok-1", "https://example.com/1"],
      ["empty-row", ""],
      ["too-big", "x".repeat(4000)],
      ["ok-2", "https://example.com/2"],
    ];
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "pdf",
      verifyDecode: false,
    });
    expect(results.filter((r) => r.status === "ok")).toHaveLength(2);
    expect(results.filter((r) => r.status === "error")).toHaveLength(2);
    const entries = unzipSync(zip);
    expect(Object.keys(entries).sort()).toEqual(["manifest.csv", "ok-1.pdf", "ok-2.pdf"]);
    expect(strFromU8(entries["ok-1.pdf"].subarray(0, 8))).toBe("%PDF-1.4");
  });

  it("supports GS1 template mode (GTIN-13 -> padded GTIN-14 + lot + serial) and logs GTIN column on error", async () => {
    const rows = [
      ["9506000134352", "LOT42", "SN001"],
      ["9506000134359", "LOT42", "SN002"], // bad check digit (should be 2)
    ];
    const mapping: BatchMapping = {
      mode: "gs1",
      payloadCol: 1, // deliberately different from gs1GtinCol
      filenameCol: 2,
      captionCol: null,
      gs1Domain: "id.example.com",
      gs1GtinCol: 0,
      gs1LotCol: 1,
      gs1SerialCol: 2,
    };
    const { results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    expect(results[0].status).toBe("ok");
    expect(results[0].payload).toBe("https://id.example.com/01/09506000134352/10/LOT42/21/SN001");
    expect(results[1].status).toBe("error");
    expect(results[1].payload).toBe("9506000134359");
    expect(results[1].error).toContain("2");
  });

  it("classifies DecodeUnavailableError as decoded='error' rather than false 'fail'", async () => {
    const spy = vi
      .spyOn(decodeMod, "decodeQR")
      .mockRejectedValue(new decodeMod.DecodeUnavailableError("offline wasm missing"));
    try {
      const { results } = await generateBatchZip(
        [["ok-1", "https://example.com/1"]],
        { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
        DEFAULT_STYLE,
        { format: "svg", verifyDecode: true },
      );
      expect(results[0].status).toBe("ok");
      expect(results[0].decoded).toBe("error");
    } finally {
      spy.mockRestore();
    }
  });

  it("aborts cleanly when AbortSignal fires mid-batch", async () => {
    const ac = new AbortController();
    const rows = Array.from({ length: 10 }, (_, i) => [`item-${i}`, `https://example.com/${i}`]);
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    const { results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
      signal: ac.signal,
      onProgress: (done) => {
        if (done === 2) ac.abort();
      },
    });
    expect(results.length).toBeLessThan(10);
    expect(results.length).toBeGreaterThanOrEqual(2);
  });

  it("auto-enables bottom frame for mapped CSV captions in SVG and PDF when frameStyle is none, preserves explicit frame styles, and skips blank captions", async () => {
    expect(applyBatchCaptionStyle(DEFAULT_STYLE, "SCAN FOR CARE")).toMatchObject({
      frameStyle: "bottom",
      frameText: "SCAN FOR CARE",
    });
    expect(
      applyBatchCaptionStyle({ ...DEFAULT_STYLE, frameStyle: "top" }, "SCAN TOP"),
    ).toMatchObject({
      frameStyle: "top",
      frameText: "SCAN TOP",
    });
    expect(
      applyBatchCaptionStyle({ ...DEFAULT_STYLE, frameStyle: "box" }, "SCAN BOX"),
    ).toMatchObject({
      frameStyle: "box",
      frameText: "SCAN BOX",
    });
    expect(applyBatchCaptionStyle(DEFAULT_STYLE, "   ")).toBe(DEFAULT_STYLE);

    const rows = [
      ["TEE-BLK-S", "https://example.com/tag/TEE-BLK-S", "SCAN FOR CARE"],
      ["TEE-PLAIN", "https://example.com/tag/TEE-PLAIN", ""],
    ];
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: 2,
    };

    // SVG output renders the auto-framed caption on row 1 and omits frame text on blank row 2
    const svgRun = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    const svgEntries = unzipSync(svgRun.zip);
    const framedSvg = strFromU8(svgEntries["TEE-BLK-S.svg"]);
    const plainSvg = strFromU8(svgEntries["TEE-PLAIN.svg"]);
    expect(framedSvg).toContain("SCAN FOR CARE");
    expect(plainSvg).not.toContain("<text");

    // PDF output renders the auto-framed caption on row 1 and omits caption text on blank row 2
    const pdfRun = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "pdf",
      verifyDecode: false,
    });
    const pdfEntries = unzipSync(pdfRun.zip);
    const framedPdf = Buffer.from(pdfEntries["TEE-BLK-S.pdf"]).toString("latin1");
    const plainPdf = Buffer.from(pdfEntries["TEE-PLAIN.pdf"]).toString("latin1");
    expect(framedPdf).toContain("(SCAN FOR CARE) Tj");
    expect(plainPdf).not.toContain(") Tj");
  });

  it("resolves row 1 sample for live preview and returns null when empty or row 1 is invalid", () => {
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: 2,
    };
    expect(resolveBatchSample([], mapping)).toBeNull();
    expect(resolveBatchSample([["SKU-1", "", "SCAN"]], mapping)).toBeNull();
    expect(
      resolveBatchSample(
        [["TEE-BLK-S", "https://example.com/tag/TEE-BLK-S", "SCAN FOR CARE"]],
        mapping,
      ),
    ).toEqual({
      rowIndex: 1,
      filename: "TEE-BLK-S",
      payload: "https://example.com/tag/TEE-BLK-S",
      caption: "SCAN FOR CARE",
    });
  });
});
