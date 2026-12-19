import { describe, it, expect, vi } from "vitest";
import { Zip, unzipSync, strFromU8 } from "fflate";
import { DEFAULT_STYLE } from "./style";
import * as decodeMod from "./decode";
import * as qrMod from "./qr";
import {
  BATCH_MAX_ROWS,
  parseBatchTable,
  sanitizeFilename,
  generateBatchZip,
  type BatchMapping,
} from "./batch";

describe("batch.ts", () => {
  it("parses RFC 4180 CSV with quoted commas, escaped quotes, CRLF, and auto-detects TSV", () => {
    const csv = 'sku,url,caption\r\n"TEE, 01","https://stitchcode.run/a","Say ""Hi"""\r\nTEE-02,https://stitchcode.run/b,Scan';
    const parsed = parseBatchTable(csv, true);
    expect(parsed.delimiter).toBe(",");
    expect(parsed.headers).toEqual(["sku", "url", "caption"]);
    expect(parsed.rows).toEqual([
      ["TEE, 01", "https://stitchcode.run/a", 'Say "Hi"'],
      ["TEE-02", "https://stitchcode.run/b", "Scan"],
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
    const many = ["sku,url", ...Array.from({ length: BATCH_MAX_ROWS + 5 }, (_, i) => `S${i},https://stitchcode.run/${i}`)].join("\n");
    const parsedMany = parseBatchTable(many, true);
    expect(parsedMany.rows).toHaveLength(BATCH_MAX_ROWS);
    expect(parsedMany.totalRowCount).toBe(BATCH_MAX_ROWS + 5);
    expect(parsedMany.truncated).toBe(true);

    const tsv = "sku\turl\nA1\thttps://stitchcode.run/1\nA2\thttps://stitchcode.run/2";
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
      ["tag", "https://stitchcode.run/1"],
      ["tag", "https://stitchcode.run/2"],
      ["tag-2", "https://stitchcode.run/3"],
      ["Tag", "https://stitchcode.run/4"],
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
      ["ok-1", "https://stitchcode.run/1"],
      ["empty-row", ""],
      ["too-big", "x".repeat(4000)],
      ["ok-2", "https://stitchcode.run/2"],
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
      gs1Domain: "id.runapparel.com",
      gs1GtinCol: 0,
      gs1LotCol: 1,
      gs1SerialCol: 2,
    };
    const { results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    expect(results[0].status).toBe("ok");
    expect(results[0].payload).toBe("https://id.runapparel.com/01/09506000134352/10/LOT42/21/SN001");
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
        [["ok-1", "https://stitchcode.run/1"]],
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

  it("aborts cleanly when AbortSignal fires mid-batch and skips ZIP finalization", async () => {
    const endSpy = vi.spyOn(Zip.prototype, "end");
    const ac = new AbortController();
    const rows = Array.from({ length: 10 }, (_, i) => [`item-${i}`, `https://stitchcode.run/${i}`]);
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    try {
      const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
        format: "svg",
        verifyDecode: false,
        signal: ac.signal,
        onProgress: (done) => {
          if (done >= 1) ac.abort();
        },
      });
      expect(results.length).toBeLessThan(10);
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(zip.byteLength).toBe(0);
      expect(endSpy).not.toHaveBeenCalled();
    } finally {
      endSpy.mockRestore();
    }
  });

  it("throttles onProgress callbacks while always emitting the final count", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => [`item-${i}`, `https://stitchcode.run/${i}`]);
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    const progressCalls: Array<[number, number]> = [];
    const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
      onProgress: (done, total) => {
        progressCalls.push([done, total]);
      },
    });
    expect(results).toHaveLength(80);
    expect(progressCalls.length).toBeGreaterThanOrEqual(2);
    expect(progressCalls.length).toBeLessThan(rows.length);
    expect(progressCalls[progressCalls.length - 1]).toEqual([80, 80]);
    const entries = unzipSync(zip);
    expect(Object.keys(entries)).toHaveLength(81);
  });

  it("streams svg+png entries using ZipDeflate and ZipPassThrough into a valid ZIP", async () => {
    const pngSignature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const blobSpy = vi
      .spyOn(qrMod, "canvasToBlob")
      .mockResolvedValue(new Blob([pngSignature], { type: "image/png" }));
    try {
      const rows = [
        ["tag-1", "https://stitchcode.run/1"],
        ["tag-2", "https://stitchcode.run/2"],
      ];
      const mapping: BatchMapping = {
        mode: "raw",
        payloadCol: 1,
        filenameCol: 0,
        captionCol: null,
      };
      const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
        format: "svg+png",
        verifyDecode: false,
      });
      expect(results).toHaveLength(2);
      expect(results.every((r) => r.status === "ok")).toBe(true);
      const entries = unzipSync(zip);
      expect(Object.keys(entries).sort()).toEqual([
        "manifest.csv",
        "tag-1.png",
        "tag-1.svg",
        "tag-2.png",
        "tag-2.svg",
      ]);
      expect(Array.from(entries["tag-1.png"])).toEqual(Array.from(pngSignature));
      expect(strFromU8(entries["tag-1.svg"])).toContain("<svg");
    } finally {
      blobSpy.mockRestore();
    }
  });
});
