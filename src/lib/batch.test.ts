import { describe, it, expect, vi } from "vitest";
import { Zip, unzipSync, strFromU8 } from "fflate";
import { DEFAULT_STYLE } from "./style";
import { validateGs1Fields } from "./payloads";
import * as decodeMod from "./decode";
import * as qrMod from "./qr";
import {
  BATCH_MAX_ROWS,
  parseBatchTable,
  resolveRowPayload,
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

  it("maps GS1 Variant and Expiry columns, formats valid leap-year dates, and reports per-row expiry errors", async () => {
    const rows = [
      ["9506000134352", "AW26", "LOT42", "SN001", "2028-02-29"],
      ["9506000134352", "AW26", "LOT42", "SN002", "280229"],
      ["9506000134352", "AW26", "LOT42", "SN003", "2027-02-30"],
      ["9506000134352", "AW26", "LOT42", "SN004", "2027-99-99"],
      ["9506000134352", "AW26", "LOT42", "SN005", "271399"],
    ];
    const mapping: BatchMapping = {
      mode: "gs1",
      payloadCol: 0,
      filenameCol: 3,
      captionCol: null,
      gs1Domain: "id.example.com",
      gs1GtinCol: 0,
      gs1CpvCol: 1,
      gs1LotCol: 2,
      gs1SerialCol: 3,
      gs1ExpiryCol: 4,
    };
    const { results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    expect(results[0].status).toBe("ok");
    expect(results[0].payload).toBe("https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN001?17=280229");
    expect(results[1].status).toBe("ok");
    expect(results[1].payload).toBe("https://id.example.com/01/09506000134352/22/AW26/10/LOT42/21/SN002?17=280229");
    expect(results[2].status).toBe("error");
    expect(results[2].error).toMatch(/valid calendar date/i);
    expect(results[3].status).toBe("error");
    expect(results[3].error).toMatch(/valid calendar date/i);
    expect(results[4].status).toBe("error");
    expect(results[4].error).toMatch(/valid calendar date/i);
  });

  it("rejects uncleaned GS1 domains with query strings, fragments, credentials, or dotless hosts in resolveRowPayload", () => {
    const baseMapping: BatchMapping = {
      mode: "gs1",
      payloadCol: 0,
      filenameCol: null,
      captionCol: null,
      gs1GtinCol: 0,
    };

    const queryRes = resolveRowPayload(["9506000134352"], {
      ...baseMapping,
      gs1Domain: "https://brand.com/products?ref=qr",
    });
    expect(queryRes.ok).toBe(false);
    if (!queryRes.ok) expect(queryRes.error).toMatch(/query string/i);

    const fragRes = resolveRowPayload(["9506000134352"], {
      ...baseMapping,
      gs1Domain: "id.example.com#frag",
    });
    expect(fragRes.ok).toBe(false);
    if (!fragRes.ok) expect(fragRes.error).toMatch(/hash fragment/i);

    const credRes = resolveRowPayload(["9506000134352"], {
      ...baseMapping,
      gs1Domain: "https://user:pass@id.example.com",
    });
    expect(credRes.ok).toBe(false);
    if (!credRes.ok) expect(credRes.error).toMatch(/username or password/i);

    const dotlessRes = resolveRowPayload(["9506000134352"], {
      ...baseMapping,
      gs1Domain: "notadomain",
    });
    expect(dotlessRes.ok).toBe(false);
    if (!dotlessRes.ok) expect(dotlessRes.error).toMatch(/full domain name with a dot/i);

    const cleanPrefixRes = resolveRowPayload(["9506000134352"], {
      ...baseMapping,
      gs1Domain: "https://brand.com/products",
    });
    expect(cleanPrefixRes).toEqual({
      ok: true,
      payload: "https://brand.com/products/01/09506000134352",
    });
  });

  it("reports batch GS1 errors in strict field priority order matching validateGs1Fields", async () => {
    const baseMapping: BatchMapping = {
      mode: "gs1",
      payloadCol: 0,
      filenameCol: 3,
      captionCol: null,
      gs1Domain: "id.example.com",
      gs1GtinCol: 0,
      gs1CpvCol: 1,
      gs1LotCol: 2,
      gs1SerialCol: 3,
      gs1ExpiryCol: 4,
    };

    // 1. Domain error takes precedence over all other field errors
    const badDomainRow = ["9506000134359", "v".repeat(21), "l".repeat(21), "s".repeat(21), "2027-02-30"];
    const domainRes = await generateBatchZip(
      [badDomainRow],
      { ...baseMapping, gs1Domain: "not a domain" },
      DEFAULT_STYLE,
      { format: "svg", verifyDecode: false },
    );
    expect(domainRes.results[0].status).toBe("error");
    expect(domainRes.results[0].error).toBe(
      validateGs1Fields({
        domain: "not a domain",
        gtin: badDomainRow[0],
        cpv: badDomainRow[1],
        lot: badDomainRow[2],
        serial: badDomainRow[3],
        expiry: badDomainRow[4],
      })["gs1.domain"],
    );

    // 2. Remaining priority order: gtin -> cpv -> lot -> serial -> expiry
    const rows = [
      ["9506000134359", "v".repeat(21), "l".repeat(21), "s".repeat(21), "2027-02-30"],
      ["9506000134352", "v".repeat(21), "l".repeat(21), "s".repeat(21), "2027-02-30"],
      ["9506000134352", "AW26", "l".repeat(21), "s".repeat(21), "2027-02-30"],
      ["9506000134352", "AW26", "LOT42", "s".repeat(21), "2027-02-30"],
      ["9506000134352", "AW26", "LOT42", "SN001", "2027-02-30"],
    ];
    const { results } = await generateBatchZip(rows, baseMapping, DEFAULT_STYLE, {
      format: "svg",
      verifyDecode: false,
    });
    const expectedKeys = ["gs1.gtin", "gs1.cpv", "gs1.lot", "gs1.serial", "gs1.expiry"] as const;
    rows.forEach((row, idx) => {
      const expectedErrors = validateGs1Fields({
        domain: "id.example.com",
        gtin: row[0],
        cpv: row[1],
        lot: row[2],
        serial: row[3],
        expiry: row[4],
      });
      expect(results[idx].status).toBe("error");
      expect(results[idx].error).toBe(expectedErrors[expectedKeys[idx]]);
    });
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

  it("aborts cleanly when AbortSignal fires mid-batch and skips ZIP finalization", async () => {
    const endSpy = vi.spyOn(Zip.prototype, "end");
    const ac = new AbortController();
    const rows = Array.from({ length: 10 }, (_, i) => [`item-${i}`, `https://example.com/${i}`]);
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

  it("propagates custom frameColor and frameTextColor into batch SVG and PDF exports alongside per-row caption overrides", async () => {
    const rows = [
      ["tag-1", "https://example.com/1", "VIEW MENU"],
      ["tag-2", "https://example.com/2", ""],
    ];
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: 2,
    };
    const framedStyle = {
      ...DEFAULT_STYLE,
      fg: "#000000",
      bg: "#ffffff",
      frameStyle: "bottom" as const,
      frameText: "SCAN ME",
      frameColor: "#ff0000",
      frameTextColor: "#ffffff",
    };

    const svgBatch = await generateBatchZip(rows, mapping, framedStyle, {
      format: "svg",
      verifyDecode: false,
    });
    const svgEntries = unzipSync(svgBatch.zip);
    const svg1 = strFromU8(svgEntries["tag-1.svg"]);
    const svg2 = strFromU8(svgEntries["tag-2.svg"]);
    expect(svg1).toContain('fill="#ff0000"');
    expect(svg1).toContain('fill="#ffffff" text-anchor="middle"');
    expect(svg1).toContain(">VIEW MENU</text>");
    expect(svg2).toContain('fill="#ff0000"');
    expect(svg2).toContain(">SCAN ME</text>");

    const pdfBatch = await generateBatchZip(rows, mapping, framedStyle, {
      format: "pdf",
      verifyDecode: false,
    });
    const pdfEntries = unzipSync(pdfBatch.zip);
    const pdf1 = strFromU8(pdfEntries["tag-1.pdf"]);
    expect(pdf1).toContain("1 0 0 rg\n");
    expect(pdf1).toContain("BT\n1 1 1 rg\n");
    expect(pdf1).toContain("(VIEW MENU) Tj");
  });

  it("generates valid EPS files + manifest.csv in ZIP using pdfWidthMm and pdfCropMarks", async () => {
    const rows = [
      ["sku-a", "https://example.com/a"],
      ["sku-b", "https://example.com/b"],
    ];
    const mapping: BatchMapping = {
      mode: "raw",
      payloadCol: 1,
      filenameCol: 0,
      captionCol: null,
    };
    const { zip, results } = await generateBatchZip(
      rows,
      mapping,
      { ...DEFAULT_STYLE, pdfWidthMm: 45, pdfCropMarks: false },
      { format: "eps", verifyDecode: false },
    );
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.status === "ok")).toBe(true);

    const entries = unzipSync(zip);
    expect(Object.keys(entries).sort()).toEqual(["manifest.csv", "sku-a.eps", "sku-b.eps"]);
    const epsText = strFromU8(entries["sku-a.eps"]);
    expect(epsText.startsWith("%!PS-Adobe-3.0 EPSF-3.0\n")).toBe(true);
    expect(epsText.trimEnd().endsWith("%%EOF")).toBe(true);
    const hiRes = epsText.match(/%%HiResBoundingBox: 0 0 ([0-9.]+) ([0-9.]+)/);
    expect(Number(hiRes![1])).toBeCloseTo((45 * 72) / 25.4, 2);
  });
});
