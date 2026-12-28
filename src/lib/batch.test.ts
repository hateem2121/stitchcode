import { describe, it, expect, vi } from "vitest";
import { Zip, unzipSync, unzlibSync, strFromU8, strToU8 } from "fflate";
import { createBatchZipStream, type BatchZipStream } from "./batchZipStream";
import { DEFAULT_STYLE } from "./style";
import * as styleMod from "./style";
import { validateGs1Fields } from "./payloads";
import * as decodeMod from "./decode";
import * as qrMod from "./qr";
import * as pdfMod from "./pdf";
import type { BatchZipWorkerRequest, BatchZipWorkerResponse } from "./batchZip.worker";
import { csvCell } from "./batchShared";
import {
  BATCH_MAX_ROWS,
  autoDetectBatchMapping,
  isSameBatchPreview,
  parseBatchTable,
  resolveRowPayload,
  sanitizeFilename,
  generateBatchZip,
  type BatchMapping,
  type BatchPreviewSnapshot,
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

    // TSV with empty leading/trailing cells must NOT lose tab delimiters via .trim()
    const tsvEmptyEdges = "\turl\tcaption\n\thttps://example.com/1\t\nSKU2\thttps://example.com/2\tBUY";
    const parsedEmptyEdges = parseBatchTable(tsvEmptyEdges, true);
    expect(parsedEmptyEdges.delimiter).toBe("\t");
    expect(parsedEmptyEdges.headers).toEqual(["Column 1", "url", "caption"]);
    expect(parsedEmptyEdges.rows[0]).toEqual(["", "https://example.com/1", ""]);

    // European semicolon-delimited CSV auto-detection
    const semiCsv = "sku;url;caption\nTEE-1;https://example.com/1;SCAN ME";
    const parsedSemi = parseBatchTable(semiCsv, true);
    expect(parsedSemi.delimiter).toBe(";");
    expect(parsedSemi.rows).toEqual([["TEE-1", "https://example.com/1", "SCAN ME"]]);
  });

  it("auto-detects batch column mappings for raw and GS1 headers", () => {
    const rawMap = autoDetectBatchMapping(["SKU_ID", "Destination URL", "CTA Label"], "raw");
    expect(rawMap.payloadCol).toBe(1);
    expect(rawMap.filenameCol).toBe(0);
    expect(rawMap.captionCol).toBe(2);

    const gs1Map = autoDetectBatchMapping(
      ["EAN_GTIN", "Variant", "Batch_Lot", "Serial", "Exp_Date", "Caption"],
      "gs1",
    );
    expect(gs1Map.gs1GtinCol).toBe(0);
    expect(gs1Map.gs1CpvCol).toBe(1);
    expect(gs1Map.gs1LotCol).toBe(2);
    expect(gs1Map.gs1SerialCol).toBe(3);
    expect(gs1Map.gs1ExpiryCol).toBe(4);
    expect(gs1Map.captionCol).toBe(5);
  });

  it("handles embedded newlines, empty/whitespace lines, hasHeader=false, and overflow edge cases past BATCH_MAX_ROWS", () => {
    // Embedded newlines, escaped quotes, quoted commas, and blank/whitespace-only lines
    const multilineCsv = [
      "\uFEFFsku,url,caption",
      '  "SKU-1", "https://example.com/1","Line 1\nLine ""2"", ok"',
      "   ",
      " , , ",
      '"SKU-2","https://example.com/2","""""quoted"""""',
      "",
      '"SKU-3","https://example.com/3","plain"',
    ].join("\n");
    const parsedMulti = parseBatchTable(multilineCsv, true);
    expect(parsedMulti.headers).toEqual(["sku", "url", "caption"]);
    expect(parsedMulti.rows).toEqual([
      ['"SKU-1"', '"https://example.com/1"', 'Line 1\nLine "2", ok'],
      ["SKU-2", "https://example.com/2", '""quoted""'],
      ["SKU-3", "https://example.com/3", "plain"],
    ]);
    expect(parsedMulti.totalRowCount).toBe(3);
    expect(parsedMulti.truncated).toBe(false);

    // hasHeader = false generates synthetic headers and keeps up to BATCH_MAX_ROWS rows
    const noHeaderSmall = parseBatchTable("A,B\nC,D,E", false);
    expect(noHeaderSmall.headers).toEqual(["Column 1", "Column 2", "Column 3"]);
    expect(noHeaderSmall.rows).toEqual([
      ["A", "B", ""],
      ["C", "D", "E"],
    ]);
    expect(noHeaderSmall.totalRowCount).toBe(2);
    expect(noHeaderSmall.truncated).toBe(false);

    const noHeaderOverflow = Array.from(
      { length: BATCH_MAX_ROWS + 3 },
      (_, i) => `R${i},https://example.com/${i}`,
    ).join("\n");
    const parsedNoHeaderOverflow = parseBatchTable(noHeaderOverflow, false);
    expect(parsedNoHeaderOverflow.headers).toEqual(["Column 1", "Column 2"]);
    expect(parsedNoHeaderOverflow.rows).toHaveLength(BATCH_MAX_ROWS);
    expect(parsedNoHeaderOverflow.rows[0]).toEqual(["R0", "https://example.com/0"]);
    expect(parsedNoHeaderOverflow.rows[BATCH_MAX_ROWS - 1]).toEqual([
      `R${BATCH_MAX_ROWS - 1}`,
      `https://example.com/${BATCH_MAX_ROWS - 1}`,
    ]);
    expect(parsedNoHeaderOverflow.totalRowCount).toBe(BATCH_MAX_ROWS + 3);
    expect(parsedNoHeaderOverflow.truncated).toBe(true);

    // Overflow rows past BATCH_MAX_ROWS: wider non-empty row updates colCount,
    // multi-line quoted fields and "" escapes do not drift totalRowCount,
    // and whitespace-only / comma-only rows (even wider ones) are ignored.
    const overflowLines = [
      "sku,url",
      ...Array.from({ length: BATCH_MAX_ROWS }, (_, i) => `S${i},https://example.com/${i}`),
      "   ",
      " , , , , , ",
      '"S-multi","https://example.com/m","line1\n""line2""\nline3"',
      "S-wide,https://example.com/w,extra1,extra2",
      '"",""',
      "S-last,https://example.com/last",
    ];
    const parsedOverflow = parseBatchTable(overflowLines.join("\r\n"), true);
    expect(parsedOverflow.rows).toHaveLength(BATCH_MAX_ROWS);
    expect(parsedOverflow.totalRowCount).toBe(BATCH_MAX_ROWS + 3);
    expect(parsedOverflow.truncated).toBe(true);
    expect(parsedOverflow.headers).toEqual(["sku", "url", "Column 3", "Column 4"]);
    expect(parsedOverflow.rows[0]).toEqual(["S0", "https://example.com/0", "", ""]);
    expect(parsedOverflow.rows[BATCH_MAX_ROWS - 1]).toEqual([
      `S${BATCH_MAX_ROWS - 1}`,
      `https://example.com/${BATCH_MAX_ROWS - 1}`,
      "",
      "",
    ]);
  });

  it("compares all seven BatchPreviewSnapshot fields in isSameBatchPreview", () => {
    const base: BatchPreviewSnapshot = {
      hasRows: true,
      rowIndex: 0,
      totalRows: 500,
      filename: "SKU-001",
      payload: "https://example.com/1",
      captionOverride: "SCAN ME",
      error: null,
    };

    expect(isSameBatchPreview(base, base)).toBe(true);
    expect(isSameBatchPreview(base, { ...base })).toBe(true);
    expect(isSameBatchPreview(base, { ...base, hasRows: false })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, rowIndex: 1 })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, totalRows: 499 })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, filename: "SKU-002" })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, payload: "https://example.com/2" })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, captionOverride: "OTHER" })).toBe(false);
    expect(isSameBatchPreview(base, { ...base, error: "Empty payload cell" })).toBe(false);
  });

  it("sanitizes path-traversal, Windows reserved names, and deduplicates case-insensitive + pre-suffixed collisions without overwriting", async () => {
    expect(sanitizeFilename("../../etc/passwd", 1)).toBe("etc-passwd");
    expect(sanitizeFilename("   ...   ", 3)).toBe("qr-003");
    expect(sanitizeFilename("SKU\u0000 01/A", 2)).toBe("SKU-01-A");
    expect(sanitizeFilename("CON", 4)).not.toMatch(/^con$/i);
    expect(sanitizeFilename("COM0", 5)).not.toMatch(/^com0$/i);
    expect(sanitizeFilename("LPT0", 6)).not.toMatch(/^lpt0$/i);
    expect(sanitizeFilename("hangtag.svg", 7)).toBe("hangtag");
    expect(sanitizeFilename("hangtag.pdf", 8)).toBe("hangtag");

    const rows = [
      ["tag", "https://example.com/1"],
      ["tag", "https://example.com/2"],
      ["tag-2", "https://example.com/3"],
      ["Tag", "https://example.com/4"],
      ["../../evil", "=CMD|' /C calc'!A0"],
      ["leading-space", " =HYPERLINK(\"http://evil\")"],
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
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(6);
    const entries = unzipSync(zip);
    // 6 SVGs + manifest.csv = 7 entries
    expect(Object.keys(entries)).toHaveLength(7);
    // Manifest starts with UTF-8 BOM (EF BB BF) for Excel and escapes formula-leading CSV cells
    expect(Array.from(entries["manifest.csv"].subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const manifest = strFromU8(entries["manifest.csv"]);
    expect(manifest).toContain(`"'=CMD|' /C calc'!A0"`);
    expect(manifest).toContain(`"'=HYPERLINK`);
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
    const pdf1Bytes = pdfEntries["tag-1.pdf"];
    const pdf1Raw = Array.from(pdf1Bytes, (b) => String.fromCharCode(b)).join("");
    const lenMatch = pdf1Raw.match(/5 0 obj\n<< \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/);
    expect(lenMatch).not.toBeNull();
    const streamStart = lenMatch!.index! + lenMatch![0].length;
    const pdf1Stream = strFromU8(
      unzlibSync(pdf1Bytes.subarray(streamStart, streamStart + Number(lenMatch![1]))),
    );
    expect(pdf1Stream).toContain("1 0 0 rg\n");
    expect(pdf1Stream).toContain("BT\n1 1 1 rg\n");
    expect(pdf1Stream).toContain("(VIEW MENU) Tj");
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

  describe("Web Worker ZIP path", () => {
    interface PostedRecord {
      message: BatchZipWorkerRequest;
      transfer?: Transferable[];
    }

    function createMockWorkerClass(options?: {
      manualAck?: boolean;
      failOnAddIndex?: number;
      failMode?: "error-event" | "messageerror-event" | "error-message";
      throwOnConstruct?: boolean;
      throwOnInitPost?: boolean;
    }) {
      const instances: MockZipWorker[] = [];

      class MockZipWorker {
        onmessage: ((event: MessageEvent<BatchZipWorkerResponse>) => void) | null = null;
        onerror: ((event: ErrorEvent) => void) | null = null;
        onmessageerror: ((event: MessageEvent) => void) | null = null;
        posted: PostedRecord[] = [];
        terminated = false;
        pendingAcks: number[] = [];
        url: URL | string;
        workerOptions?: WorkerOptions;
        private zipStream: BatchZipStream | null = null;
        private addCount = 0;

        constructor(url: URL | string, opts?: WorkerOptions) {
          if (options?.throwOnConstruct) {
            throw new Error("Worker blocked by CSP");
          }
          this.url = url;
          this.workerOptions = opts;
          instances.push(this);
        }

        flushNextAck(): boolean {
          const id = this.pendingAcks.shift();
          if (id === undefined || this.terminated) return false;
          this.onmessage?.({ data: { type: "ack", id } } as MessageEvent<BatchZipWorkerResponse>);
          return true;
        }

        flushAllAcks(): void {
          while (this.flushNextAck()) {
            // drain
          }
        }

        postMessage(message: BatchZipWorkerRequest, transfer?: Transferable[]): void {
          if (
            (message.type === "init" || message.type === "run-vector-batch") &&
            options?.throwOnInitPost
          ) {
            throw new Error("Failed to post init");
          }
          this.posted.push({ message, transfer });

          if (message.type === "init") {
            this.zipStream?.reset();
            this.zipStream = createBatchZipStream();
            return;
          }

          if (message.type === "abort") {
            this.zipStream?.reset();
            this.zipStream = null;
            return;
          }

          if (message.type === "add") {
            this.addCount++;
            if (options?.failOnAddIndex === this.addCount) {
              const mode = options.failMode ?? "error-event";
              queueMicrotask(() => {
                if (this.terminated) return;
                if (mode === "error-event") {
                  this.onerror?.({ message: "Simulated worker crash" } as ErrorEvent);
                } else if (mode === "messageerror-event") {
                  this.onmessageerror?.({} as MessageEvent);
                } else {
                  this.onmessage?.({
                    data: { type: "error", message: "Simulated compression failure" },
                  } as MessageEvent<BatchZipWorkerResponse>);
                }
              });
              return;
            }

            if (this.zipStream) {
              const bytes = new Uint8Array(message.data);
              this.zipStream.add(message.name, bytes, message.mode);
            }

            if (options?.manualAck) {
              this.pendingAcks.push(message.id);
            } else {
              queueMicrotask(() => {
                if (this.terminated) return;
                this.onmessage?.({
                  data: { type: "ack", id: message.id },
                } as MessageEvent<BatchZipWorkerResponse>);
              });
            }
            return;
          }

          if (message.type === "end") {
            queueMicrotask(() => {
              if (this.terminated || !this.zipStream) return;
              const out = this.zipStream.finish();
              this.zipStream = null;
              this.onmessage?.({
                data: { type: "done", buffer: out.buffer },
              } as MessageEvent<BatchZipWorkerResponse>);
            });
          }
        }

        terminate(): void {
          this.terminated = true;
        }
      }

      return { MockZipWorker, instances };
    }

    it("streams transferable add payloads (deflate + store + manifest.csv) matching sync ZIP output and terminates worker", async () => {
      const pngSignature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const blobSpy = vi
        .spyOn(qrMod, "canvasToBlob")
        .mockResolvedValue(new Blob([pngSignature], { type: "image/png" }));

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

      try {
        // Baseline via sync fallback (Worker undefined in jsdom)
        const syncRes = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
          format: "svg+png",
          verifyDecode: false,
        });

        const { MockZipWorker, instances } = createMockWorkerClass();
        vi.stubGlobal("Worker", MockZipWorker);
        try {
          const workerRes = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
            format: "svg+png",
            verifyDecode: false,
          });

          expect(instances).toHaveLength(1);
          const worker = instances[0];
          expect(worker.terminated).toBe(true);

          const addPosts = worker.posted.filter((p) => p.message.type === "add");
          expect(addPosts).toHaveLength(5); // 2 svg + 2 png + manifest.csv
          for (const post of addPosts) {
            expect(post.message.type).toBe("add");
            if (post.message.type === "add") {
              expect(post.message.data).toBeInstanceOf(ArrayBuffer);
              expect(post.transfer).toEqual([post.message.data]);
              if (post.message.name.endsWith(".png")) {
                expect(post.message.mode).toBe("store");
              } else {
                expect(post.message.mode).toBe("deflate");
              }
            }
          }
          expect(worker.posted[0].message).toEqual({ type: "init" });
          expect(worker.posted[worker.posted.length - 1].message).toEqual({ type: "end" });

          // Exact same ZIP entries and byte length as sync fallback
          expect(workerRes.zip.byteLength).toBe(syncRes.zip.byteLength);
          const workerEntries = unzipSync(workerRes.zip);
          const syncEntries = unzipSync(syncRes.zip);
          expect(Object.keys(workerEntries).sort()).toEqual(Object.keys(syncEntries).sort());
          for (const key of Object.keys(syncEntries)) {
            expect(Array.from(workerEntries[key])).toEqual(Array.from(syncEntries[key]));
          }
        } finally {
          vi.unstubAllGlobals();
        }
      } finally {
        blobSpy.mockRestore();
      }
    });

    it("copies subarray slices into tight ArrayBuffers before transferring to worker", async () => {
      const backing = new Uint8Array([0xaa, 0xbb, 0x25, 0x50, 0x44, 0x46, 0xcc, 0xdd]);
      const slice = backing.subarray(2, 6); // "%PDF"
      const pdfSpy = vi.spyOn(pdfMod, "renderPDF").mockReturnValue(slice);
      const decodeSpy = vi
        .spyOn(styleMod, "verifyQRCanvasDecode")
        .mockResolvedValue({ status: "pass", ms: 1 });
      const { MockZipWorker, instances } = createMockWorkerClass();
      vi.stubGlobal("Worker", MockZipWorker);

      try {
        const { zip } = await generateBatchZip(
          [["slice-row", "https://example.com/slice"]],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          { format: "pdf", verifyDecode: true },
        );

        const pdfPost = instances[0].posted.find(
          (p) => p.message.type === "add" && p.message.name === "slice-row.pdf",
        );
        expect(pdfPost).toBeDefined();
        if (pdfPost && pdfPost.message.type === "add") {
          expect(pdfPost.message.data).not.toBe(backing.buffer);
          expect(pdfPost.message.data.byteLength).toBe(4);
          expect(strFromU8(new Uint8Array(pdfPost.message.data))).toBe("%PDF");
        }
        const entries = unzipSync(zip);
        expect(strFromU8(entries["slice-row.pdf"])).toBe("%PDF");
      } finally {
        vi.unstubAllGlobals();
        decodeSpy.mockRestore();
        pdfSpy.mockRestore();
      }
    });

    it("enforces bounded backpressure (at most 4 unacknowledged entries in flight)", async () => {
      const decodeSpy = vi
        .spyOn(styleMod, "verifyQRCanvasDecode")
        .mockResolvedValue({ status: "pass", ms: 1 });
      const { MockZipWorker, instances } = createMockWorkerClass({ manualAck: true });
      vi.stubGlobal("Worker", MockZipWorker);

      const rows = Array.from({ length: 7 }, (_, i) => [`row-${i}`, `https://example.com/${i}`]);
      const mapping: BatchMapping = {
        mode: "raw",
        payloadCol: 1,
        filenameCol: 0,
        captionCol: null,
      };

      try {
        const promise = generateBatchZip(rows, mapping, DEFAULT_STYLE, {
          format: "svg",
          verifyDecode: true,
        });

        // Wait until the backpressure cap (4 unacknowledged entries) is reached
        await vi.waitFor(() => {
          expect(instances).toHaveLength(1);
          expect(instances[0].posted.filter((p) => p.message.type === "add")).toHaveLength(4);
          expect(instances[0].pendingAcks).toHaveLength(4);
        });
        const worker = instances[0];
        // Confirm a 5th entry is not posted while 4 remain unacknowledged
        await new Promise((r) => setTimeout(r, 20));
        expect(worker.posted.filter((p) => p.message.type === "add")).toHaveLength(4);
        expect(worker.pendingAcks).toHaveLength(4);

        // Acknowledge one entry -> 5th entry should be posted, still bounded to 4 in flight
        worker.flushNextAck();
        await vi.waitFor(() => {
          expect(worker.posted.filter((p) => p.message.type === "add")).toHaveLength(5);
          expect(worker.pendingAcks).toHaveLength(4);
        });

        // Drain all remaining acks until batch completes
        const drainTimer = setInterval(() => worker.flushAllAcks(), 5);
        try {
          const { zip, results } = await promise;
          expect(results).toHaveLength(7);
          expect(worker.terminated).toBe(true);
          expect(Object.keys(unzipSync(zip))).toHaveLength(8); // 7 svgs + manifest.csv
        } finally {
          clearInterval(drainTimer);
        }
      } finally {
        vi.unstubAllGlobals();
        decodeSpy.mockRestore();
      }
    });

    it("posts abort and terminates worker immediately when AbortSignal fires", async () => {
      const decodeSpy = vi
        .spyOn(styleMod, "verifyQRCanvasDecode")
        .mockResolvedValue({ status: "pass", ms: 1 });
      const { MockZipWorker, instances } = createMockWorkerClass({ manualAck: true });
      vi.stubGlobal("Worker", MockZipWorker);
      const ac = new AbortController();

      const rows = Array.from({ length: 8 }, (_, i) => [`row-${i}`, `https://example.com/${i}`]);
      const mapping: BatchMapping = {
        mode: "raw",
        payloadCol: 1,
        filenameCol: 0,
        captionCol: null,
      };

      try {
        const promise = generateBatchZip(rows, mapping, DEFAULT_STYLE, {
          format: "svg",
          verifyDecode: true,
          signal: ac.signal,
        });

        // Wait until blocked on backpressure at 4 in-flight entries
        await vi.waitFor(() => {
          expect(instances).toHaveLength(1);
          expect(instances[0].pendingAcks).toHaveLength(4);
        });
        const worker = instances[0];
        expect(worker.terminated).toBe(false);

        ac.abort();
        const { zip, results } = await promise;

        expect(zip.byteLength).toBe(0);
        expect(results.length).toBeLessThan(8);
        expect(worker.terminated).toBe(true);
        expect(worker.posted.some((p) => p.message.type === "abort")).toBe(true);
        expect(worker.posted.some((p) => p.message.type === "end")).toBe(false);
      } finally {
        vi.unstubAllGlobals();
        decodeSpy.mockRestore();
      }
    });

    it.each(["error-event", "messageerror-event", "error-message"] as const)(
      "rejects and terminates worker on %s",
      async (failMode) => {
        const decodeSpy = vi
          .spyOn(styleMod, "verifyQRCanvasDecode")
          .mockResolvedValue({ status: "pass", ms: 1 });
        const { MockZipWorker, instances } = createMockWorkerClass({
          failOnAddIndex: 2,
          failMode,
        });
        vi.stubGlobal("Worker", MockZipWorker);

        const rows = Array.from({ length: 5 }, (_, i) => [`row-${i}`, `https://example.com/${i}`]);
        const mapping: BatchMapping = {
          mode: "raw",
          payloadCol: 1,
          filenameCol: 0,
          captionCol: null,
        };

        try {
          await expect(
            generateBatchZip(rows, mapping, DEFAULT_STYLE, {
              format: "svg",
              verifyDecode: true,
            }),
          ).rejects.toThrow(/worker|compression/i);
          expect(instances).toHaveLength(1);
          expect(instances[0].terminated).toBe(true);
        } finally {
          vi.unstubAllGlobals();
          decodeSpy.mockRestore();
        }
      },
    );

    it("falls back to synchronous fflate.Zip when Worker construction throws", async () => {
      const { MockZipWorker } = createMockWorkerClass({ throwOnConstruct: true });
      vi.stubGlobal("Worker", MockZipWorker);

      try {
        const { zip, results } = await generateBatchZip(
          [["fallback-1", "https://example.com/fallback"]],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          { format: "svg", verifyDecode: false },
        );
        expect(results).toHaveLength(1);
        expect(results[0].status).toBe("ok");
        const entries = unzipSync(zip);
        expect(Object.keys(entries).sort()).toEqual(["fallback-1.svg", "manifest.csv"]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("falls back to synchronous fflate.Zip when initial worker postMessage throws", async () => {
      const { MockZipWorker, instances } = createMockWorkerClass({ throwOnInitPost: true });
      vi.stubGlobal("Worker", MockZipWorker);

      try {
        const { zip, results } = await generateBatchZip(
          [["fallback-2", "https://example.com/fallback2"]],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          { format: "svg", verifyDecode: false },
        );
        expect(results).toHaveLength(1);
        expect(results[0].status).toBe("ok");
        expect(instances[0].terminated).toBe(true);
        const entries = unzipSync(zip);
        expect(Object.keys(entries).sort()).toEqual(["fallback-2.svg", "manifest.csv"]);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe("createBatchZipStream", () => {
    it("streams deflated and stored entries into a tight Uint8Array<ArrayBuffer>", () => {
      const stream = createBatchZipStream();
      const textPayload = strToU8("hello ".repeat(40));
      const binaryPayload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

      stream.addDeflated("notes.txt", textPayload);
      stream.addStored("image.png", binaryPayload);

      const zip = stream.finish();
      expect(zip).toBeInstanceOf(Uint8Array);
      expect(zip.buffer).toBeInstanceOf(ArrayBuffer);
      expect(zip.byteOffset).toBe(0);
      expect(zip.byteLength).toBe(zip.buffer.byteLength);

      const entries = unzipSync(zip);
      expect(Object.keys(entries).sort()).toEqual(["image.png", "notes.txt"]);
      expect(strFromU8(entries["notes.txt"])).toBe("hello ".repeat(40));
      expect(Array.from(entries["image.png"])).toEqual(Array.from(binaryPayload));

      // Verify compression method in ZIP Central Directory headers: 8 = deflate, 0 = store
      const view = new DataView(zip.buffer);
      let eocd = -1;
      for (let i = zip.byteLength - 22; i >= 0; i--) {
        if (view.getUint32(i, true) === 0x06054b50) {
          eocd = i;
          break;
        }
      }
      expect(eocd).toBeGreaterThanOrEqual(0);
      const entryCount = view.getUint16(eocd + 10, true);
      let pos = view.getUint32(eocd + 16, true);
      const methods: Record<string, number> = {};
      for (let i = 0; i < entryCount; i++) {
        expect(view.getUint32(pos, true)).toBe(0x02014b50);
        const method = view.getUint16(pos + 10, true);
        const nameLen = view.getUint16(pos + 28, true);
        const extraLen = view.getUint16(pos + 30, true);
        const commentLen = view.getUint16(pos + 32, true);
        const name = strFromU8(zip.subarray(pos + 46, pos + 46 + nameLen));
        methods[name] = method;
        pos += 46 + nameLen + extraLen + commentLen;
      }
      expect(methods["notes.txt"]).toBe(8);
      expect(methods["image.png"]).toBe(0);
    });

    it("resets stream state on reset() and finish()", () => {
      const stream = createBatchZipStream();
      stream.addDeflated("a.txt", strToU8("abc"));
      stream.reset();

      expect(() => stream.addDeflated("b.txt", strToU8("def"))).toThrow(
        "ZIP stream is not initialized",
      );
      expect(() => stream.addStored("c.bin", new Uint8Array([1, 2]))).toThrow(
        "ZIP stream is not initialized",
      );
      expect(() => stream.finish()).toThrow("ZIP stream is not initialized");

      const finished = createBatchZipStream();
      finished.addStored("only.bin", new Uint8Array([9, 8, 7]));
      const zip = finished.finish();
      expect(Array.from(unzipSync(zip)["only.bin"])).toEqual([9, 8, 7]);
      expect(() => finished.finish()).toThrow("ZIP stream is not initialized");
    });

    it("propagates errors reported by the fflate.Zip callback on add and finish", async () => {
      vi.resetModules();
      try {
        let failOnEnd = false;
        vi.doMock("fflate", () => {
          class FakeZip {
            private cb: (err: Error | null, data: Uint8Array, final: boolean) => void;
            constructor(cb: (err: Error | null, data: Uint8Array, final: boolean) => void) {
              this.cb = cb;
            }
            add(entry: { ondata?: (err: Error | null, data: Uint8Array, final: boolean) => void }) {
              entry.ondata = (err, data, final) => {
                this.cb(err, data, final);
              };
            }
            end() {
              if (failOnEnd) {
                this.cb(new Error("Simulated ZIP end failure"), new Uint8Array(0), true);
              }
            }
          }
          class FakeEntry {
            ondata?: (err: Error | null, data: Uint8Array, final: boolean) => void;
            push() {
              if (!failOnEnd) {
                this.ondata?.(new Error("Simulated ZIP entry failure"), new Uint8Array(0), true);
              }
            }
          }
          return {
            Zip: FakeZip,
            ZipDeflate: FakeEntry,
            ZipPassThrough: FakeEntry,
          };
        });

        const { createBatchZipStream: createMockedStream } = await import("./batchZipStream");

        const addFailStream = createMockedStream();
        expect(() => addFailStream.addDeflated("bad.svg", new Uint8Array([1, 2, 3]))).toThrow(
          "Simulated ZIP entry failure",
        );

        failOnEnd = true;
        const endFailStream = createMockedStream();
        endFailStream.addStored("ok.png", new Uint8Array([4, 5, 6]));
        expect(() => endFailStream.finish()).toThrow("Simulated ZIP end failure");
      } finally {
        vi.doUnmock("fflate");
        vi.resetModules();
      }
    });
  });

  describe("batchZip.worker message flow", () => {
    interface WorkerScopeHarness {
      dispatch: (msg: BatchZipWorkerRequest) => void;
      posted: Array<{ message: BatchZipWorkerResponse; transfer?: Transferable[] }>;
      cleanup: () => void;
    }

    async function loadWorkerHarness(): Promise<WorkerScopeHarness> {
      vi.resetModules();
      const scope = globalThis as unknown as {
        onmessage: ((event: MessageEvent<BatchZipWorkerRequest>) => void) | null;
        postMessage: (message: BatchZipWorkerResponse, transfer?: Transferable[]) => void;
      };
      const prevOnMessage = scope.onmessage;
      const prevPostMessage = scope.postMessage;
      const posted: Array<{ message: BatchZipWorkerResponse; transfer?: Transferable[] }> = [];

      scope.onmessage = null;
      scope.postMessage = (message: BatchZipWorkerResponse, transfer?: Transferable[]) => {
        posted.push({ message, transfer });
      };

      await import("./batchZip.worker");
      const getHandler = () => scope.onmessage;
      const handler = getHandler();
      if (!handler) {
        scope.onmessage = prevOnMessage;
        scope.postMessage = prevPostMessage;
        throw new Error("batchZip.worker did not register onmessage handler");
      }

      return {
        dispatch(msg: BatchZipWorkerRequest) {
          handler({ data: msg } as MessageEvent<BatchZipWorkerRequest>);
        },
        posted,
        cleanup() {
          scope.onmessage = prevOnMessage;
          scope.postMessage = prevPostMessage;
        },
      };
    }

    it("handles init, deflate/store add with acks, and end with transferable ArrayBuffer", async () => {
      const harness = await loadWorkerHarness();
      try {
        harness.dispatch({ type: "init" });
        const svgBytes = strToU8("<svg/>");
        const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

        harness.dispatch({
          type: "add",
          id: 1,
          name: "code.svg",
          data: svgBytes.slice().buffer,
          mode: "deflate",
        });
        harness.dispatch({
          type: "add",
          id: 2,
          name: "code.png",
          data: pngBytes.slice().buffer,
          mode: "store",
        });
        harness.dispatch({ type: "end" });

        expect(harness.posted).toHaveLength(3);
        expect(harness.posted[0].message).toEqual({ type: "ack", id: 1 });
        expect(harness.posted[1].message).toEqual({ type: "ack", id: 2 });

        const doneRecord = harness.posted[2];
        expect(doneRecord.message.type).toBe("done");
        if (doneRecord.message.type === "done") {
          expect(doneRecord.message.buffer).toBeInstanceOf(ArrayBuffer);
          expect(doneRecord.transfer).toEqual([doneRecord.message.buffer]);
          const entries = unzipSync(new Uint8Array(doneRecord.message.buffer));
          expect(Object.keys(entries).sort()).toEqual(["code.png", "code.svg"]);
          expect(strFromU8(entries["code.svg"])).toBe("<svg/>");
          expect(Array.from(entries["code.png"])).toEqual(Array.from(pngBytes));
        }
      } finally {
        harness.cleanup();
      }
    });

    it("reports 'ZIP stream is not initialized' when add or end arrives before init or after abort", async () => {
      const harness = await loadWorkerHarness();
      try {
        harness.dispatch({
          type: "add",
          id: 1,
          name: "early.svg",
          data: new Uint8Array([1]).buffer,
          mode: "deflate",
        });
        harness.dispatch({ type: "end" });

        expect(harness.posted).toEqual([
          { message: { type: "error", message: "ZIP stream is not initialized" }, transfer: undefined },
          { message: { type: "error", message: "ZIP stream is not initialized" }, transfer: undefined },
        ]);

        harness.posted.length = 0;
        harness.dispatch({ type: "init" });
        harness.dispatch({ type: "abort" });
        harness.dispatch({
          type: "add",
          id: 2,
          name: "after-abort.svg",
          data: new Uint8Array([2]).buffer,
          mode: "store",
        });
        harness.dispatch({ type: "end" });

        expect(harness.posted).toEqual([
          { message: { type: "error", message: "ZIP stream is not initialized" }, transfer: undefined },
          { message: { type: "error", message: "ZIP stream is not initialized" }, transfer: undefined },
        ]);
      } finally {
        harness.cleanup();
      }
    });

    it("posts an error response and resets the stream when compression fails inside the worker", async () => {
      vi.resetModules();
      try {
        vi.doMock("./batchZipStream", () => ({
          createBatchZipStream: () => ({
            add() {
              throw new Error("Simulated worker deflate error");
            },
            addDeflated() {
              throw new Error("Simulated worker deflate error");
            },
            addStored() {
              throw new Error("Simulated worker deflate error");
            },
            finish() {
              return new Uint8Array(0);
            },
            reset: vi.fn(),
          }),
        }));

        const harness = await loadWorkerHarness();
        try {
          harness.dispatch({ type: "init" });
          harness.dispatch({
            type: "add",
            id: 1,
            name: "boom.svg",
            data: new Uint8Array([1, 2, 3]).buffer,
            mode: "deflate",
          });
          // After the error, the worker resets its stream, so a subsequent end must report uninitialized.
          harness.dispatch({ type: "end" });

          expect(harness.posted).toEqual([
            { message: { type: "error", message: "Simulated worker deflate error" }, transfer: undefined },
            { message: { type: "error", message: "ZIP stream is not initialized" }, transfer: undefined },
          ]);
        } finally {
          harness.cleanup();
        }
      } finally {
        vi.doUnmock("./batchZipStream");
        vi.resetModules();
      }
    });
  });

  describe("Web Worker vector-batch path", () => {
    /**
     * Bridges `new Worker(...)` in `generateBatchZip` directly to the real
     * `batchZip.worker.ts` message handler so parity, logo round-trips,
     * progress throttling, abort, and error paths execute the real worker code.
     */
    async function createRealVectorWorkerMock(options?: {
      failMode?: "error-event" | "messageerror-event" | "error-message";
      deferRun?: boolean;
    }) {
      vi.resetModules();
      const scope = globalThis as unknown as {
        onmessage: ((event: MessageEvent<BatchZipWorkerRequest>) => void) | null;
        postMessage: (message: BatchZipWorkerResponse, transfer?: Transferable[]) => void;
      };
      const prevOnMessage = scope.onmessage;
      const prevPostMessage = scope.postMessage;

      let activeInstance: RealBackedWorker | null = null;
      const instances: RealBackedWorker[] = [];

      scope.onmessage = null;
      scope.postMessage = (message: BatchZipWorkerResponse, transfer?: Transferable[]) => {
        const inst = activeInstance;
        if (!inst || inst.terminated) return;
        inst.responses.push({ message, transfer });
        queueMicrotask(() => {
          if (inst.terminated) return;
          inst.onmessage?.({ data: message } as MessageEvent<BatchZipWorkerResponse>);
        });
      };

      await import("./batchZip.worker");
      const workerHandler = scope.onmessage as
        | ((event: MessageEvent<BatchZipWorkerRequest>) => void)
        | null;
      if (!workerHandler) {
        scope.onmessage = prevOnMessage;
        scope.postMessage = prevPostMessage;
        throw new Error("batchZip.worker did not register onmessage handler");
      }

      class RealBackedWorker {
        onmessage: ((event: MessageEvent<BatchZipWorkerResponse>) => void) | null = null;
        onerror: ((event: ErrorEvent) => void) | null = null;
        onmessageerror: ((event: MessageEvent) => void) | null = null;
        posted: Array<{ message: BatchZipWorkerRequest; transfer?: Transferable[] }> = [];
        responses: Array<{ message: BatchZipWorkerResponse; transfer?: Transferable[] }> = [];
        terminated = false;
        private deferredMessages: BatchZipWorkerRequest[] = [];

        constructor() {
          // eslint-disable-next-line @typescript-eslint/no-this-alias
          activeInstance = this;
          instances.push(this);
        }

        flushDeferred(): void {
          const queue = this.deferredMessages.splice(0);
          for (const msg of queue) {
            if (this.terminated) return;
            workerHandler!({ data: msg } as MessageEvent<BatchZipWorkerRequest>);
          }
        }

        postMessage(message: BatchZipWorkerRequest, transfer?: Transferable[]): void {
          this.posted.push({ message, transfer });

          if (message.type === "run-vector-batch" && options?.failMode) {
            const mode = options.failMode;
            queueMicrotask(() => {
              if (this.terminated) return;
              if (mode === "error-event") {
                this.onerror?.({ message: "Simulated vector worker crash" } as ErrorEvent);
              } else if (mode === "messageerror-event") {
                this.onmessageerror?.({} as MessageEvent);
              } else {
                this.onmessage?.({
                  data: { type: "error", message: "Simulated vector worker error" },
                } as MessageEvent<BatchZipWorkerResponse>);
              }
            });
            return;
          }

          if (message.type === "run-vector-batch" && options?.deferRun) {
            this.deferredMessages.push(message);
            return;
          }

          queueMicrotask(() => {
            if (this.terminated) return;
            workerHandler!({ data: message } as MessageEvent<BatchZipWorkerRequest>);
          });
        }

        terminate(): void {
          this.terminated = true;
        }
      }

      return {
        RealBackedWorker,
        instances,
        cleanup() {
          scope.onmessage = prevOnMessage;
          scope.postMessage = prevPostMessage;
        },
      };
    }

    it.each(["svg", "pdf", "eps"] as const)(
      "matches synchronous fallback output byte-for-byte for %s (invalid rows, duplicate names, captions, frame colors, print options)",
      async (format) => {
        const rows = [
          ["SKU-A", "https://stitchcode.run/a", "TAG A"],
          ["sku-a", "https://stitchcode.run/b", "TAG B"],
          ["empty-row", "   ", "IGNORED"],
          ["CON", "https://stitchcode.run/reserved", ""],
          ["too-long", "x".repeat(4000), ""],
          ["=SUM(A1)", "https://stitchcode.run/formula", "SCAN"],
        ];
        const mapping: BatchMapping = {
          mode: "raw",
          payloadCol: 1,
          filenameCol: 0,
          captionCol: 2,
        };
        const style = {
          ...DEFAULT_STYLE,
          frameStyle: "bottom" as const,
          frameText: "DEFAULT",
          frameColor: "#1a2b3c",
          frameTextColor: "#f0e1d2",
          pdfWidthMm: 62,
          pdfCropMarks: true,
        };

        // Baseline via synchronous fallback (Worker undefined)
        const syncRes = await generateBatchZip(rows, mapping, style, {
          format,
          verifyDecode: false,
        });

        const mock = await createRealVectorWorkerMock();
        vi.stubGlobal("Worker", mock.RealBackedWorker);
        try {
          const workerRes = await generateBatchZip(rows, mapping, style, {
            format,
            verifyDecode: false,
          });

          expect(mock.instances).toHaveLength(1);
          const worker = mock.instances[0];
          expect(worker.terminated).toBe(true);

          // Single run-vector-batch command; zero per-row `add` transfers
          expect(worker.posted).toHaveLength(1);
          expect(worker.posted[0].message.type).toBe("run-vector-batch");
          expect(worker.posted.some((p) => p.message.type === "add")).toBe(false);

          // Only the final compressed ZIP ArrayBuffer is transferred back
          const doneReply = worker.responses.find((r) => r.message.type === "vector-batch-done");
          expect(doneReply).toBeDefined();
          if (doneReply && doneReply.message.type === "vector-batch-done") {
            expect(doneReply.message.buffer).toBeInstanceOf(ArrayBuffer);
            expect(doneReply.transfer).toEqual([doneReply.message.buffer]);
          }

          expect(workerRes.results).toEqual(syncRes.results);
          const workerEntries = unzipSync(workerRes.zip);
          const syncEntries = unzipSync(syncRes.zip);
          expect(Object.keys(workerEntries).sort()).toEqual(Object.keys(syncEntries).sort());
          for (const key of Object.keys(syncEntries)) {
            expect(Array.from(workerEntries[key])).toEqual(Array.from(syncEntries[key]));
          }
        } finally {
          vi.unstubAllGlobals();
          mock.cleanup();
        }
      },
    );

    it("matches synchronous fallback output in GS1 mode including validation error priority", async () => {
      const rows = [
        ["09506000134352", "LOT1", "SER1", "261231", "valid-gs1"],
        ["12345", "LOT2", "SER2", "261231", "bad-gtin"],
        ["09506000134352", "LOT3", "SER3", "999999", "bad-expiry"],
      ];
      const mapping: BatchMapping = {
        mode: "gs1",
        payloadCol: 0,
        filenameCol: 4,
        captionCol: null,
        gs1Domain: "id.stitchcode.run",
        gs1GtinCol: 0,
        gs1LotCol: 1,
        gs1SerialCol: 2,
        gs1ExpiryCol: 3,
      };

      const syncRes = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
        format: "svg",
        verifyDecode: false,
      });

      const mock = await createRealVectorWorkerMock();
      vi.stubGlobal("Worker", mock.RealBackedWorker);
      try {
        const workerRes = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
          format: "svg",
          verifyDecode: false,
        });

        expect(workerRes.results).toEqual(syncRes.results);
        const workerEntries = unzipSync(workerRes.zip);
        const syncEntries = unzipSync(syncRes.zip);
        expect(Object.keys(workerEntries).sort()).toEqual(Object.keys(syncEntries).sort());
        for (const key of Object.keys(syncEntries)) {
          expect(Array.from(workerEntries[key])).toEqual(Array.from(syncEntries[key]));
        }
      } finally {
        vi.unstubAllGlobals();
        mock.cleanup();
      }
    });

    it.each(["stitch", "inlay"] as const)(
      "caches %s logo grids per distinct matrix size in the worker and matches sync fallback bytes",
      async (logoMode) => {
        const rasterizeSpy = vi
          .spyOn(styleMod, "rasterizeLogoGrid")
          .mockImplementation(async (_logo, n, params) => {
            const res = params.mode === "stitch" ? 3 : 1;
            const side = n * res;
            const grid = new Uint8Array(side * side);
            for (let i = 0; i < grid.length; i++) {
              grid[i] = (i + n) % 2;
            }
            return grid;
          });

        // First 2 rows share the same short QR version; next 2 rows force a larger QR version
        const rows = [
          ["short-1", "https://stitchcode.run/1"],
          ["short-2", "https://stitchcode.run/2"],
          ["long-1", `https://stitchcode.run/${"a".repeat(120)}`],
          ["long-2", `https://stitchcode.run/${"b".repeat(120)}`],
        ];
        const mapping: BatchMapping = {
          mode: "raw",
          payloadCol: 1,
          filenameCol: 0,
          captionCol: null,
        };
        const style = {
          ...DEFAULT_STYLE,
          ec: "H" as const,
          logo: "data:image/png;base64,AAAA",
          logoMode,
        };

        try {
          const syncRes = await generateBatchZip(rows, mapping, style, {
            format: "svg",
            verifyDecode: false,
          });
          expect(rasterizeSpy).toHaveBeenCalledTimes(2);
          rasterizeSpy.mockClear();

          const mock = await createRealVectorWorkerMock();
          vi.stubGlobal("Worker", mock.RealBackedWorker);
          try {
            const workerRes = await generateBatchZip(rows, mapping, style, {
              format: "svg",
              verifyDecode: false,
            });

            // Main thread rasterizes once per distinct matrix size, not once per row
            expect(rasterizeSpy).toHaveBeenCalledTimes(2);
            const worker = mock.instances[0];
            const logoRequests = worker.responses.filter((r) => r.message.type === "logo-request");
            expect(logoRequests).toHaveLength(2);
            const logoResponses = worker.posted.filter((p) => p.message.type === "logo-response");
            expect(logoResponses).toHaveLength(2);
            for (const resp of logoResponses) {
              if (resp.message.type === "logo-response") {
                expect(resp.transfer).toEqual([resp.message.grid]);
              }
            }

            expect(workerRes.results).toEqual(syncRes.results);
            const workerEntries = unzipSync(workerRes.zip);
            const syncEntries = unzipSync(syncRes.zip);
            expect(Object.keys(workerEntries).sort()).toEqual(Object.keys(syncEntries).sort());
            for (const key of Object.keys(syncEntries)) {
              expect(Array.from(workerEntries[key])).toEqual(Array.from(syncEntries[key]));
            }
          } finally {
            vi.unstubAllGlobals();
            mock.cleanup();
          }
        } finally {
          rasterizeSpy.mockRestore();
        }
      },
    );

    it("isolates per-row errors when main-thread rasterizeLogoGrid rejects during worker run", async () => {
      const rasterizeSpy = vi
        .spyOn(styleMod, "rasterizeLogoGrid")
        .mockRejectedValue(new Error("Corrupt logo data URL"));

      const mock = await createRealVectorWorkerMock();
      vi.stubGlobal("Worker", mock.RealBackedWorker);
      try {
        const { zip, results } = await generateBatchZip(
          [["logo-fail", "https://stitchcode.run/fail"]],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          { ...DEFAULT_STYLE, logo: "data:image/png;base64,BAD" },
          { format: "svg", verifyDecode: false },
        );

        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({
          index: 1,
          filename: "logo-fail",
          status: "error",
          decoded: "skipped",
          error: "Corrupt logo data URL",
        });
        expect(Object.keys(unzipSync(zip))).toEqual(["manifest.csv"]);
      } finally {
        vi.unstubAllGlobals();
        mock.cleanup();
        rasterizeSpy.mockRestore();
      }
    });

    it("forwards throttled progress messages and always emits the final row count", async () => {
      let nowMs = 1000;
      const perfSpy = vi.spyOn(performance, "now").mockImplementation(() => {
        nowMs += 10; // 10 ms per call -> should throttle at 55 ms intervals
        return nowMs;
      });

      const mock = await createRealVectorWorkerMock();
      vi.stubGlobal("Worker", mock.RealBackedWorker);
      const progressCalls: Array<[number, number]> = [];
      const rows = Array.from({ length: 12 }, (_, i) => [`p-${i + 1}`, `https://example.com/${i}`]);

      try {
        const { results } = await generateBatchZip(
          rows,
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          {
            format: "svg",
            verifyDecode: false,
            onProgress: (done, total) => progressCalls.push([done, total]),
          },
        );

        expect(results).toHaveLength(12);
        expect(progressCalls.length).toBeGreaterThanOrEqual(2);
        expect(progressCalls.length).toBeLessThan(12);
        expect(progressCalls[0]).toEqual([1, 12]);
        expect(progressCalls[progressCalls.length - 1]).toEqual([12, 12]);
      } finally {
        vi.unstubAllGlobals();
        mock.cleanup();
        perfSpy.mockRestore();
      }
    });

    it("terminates worker immediately on AbortSignal and resolves with empty ZIP", async () => {
      const mock = await createRealVectorWorkerMock({ deferRun: true });
      vi.stubGlobal("Worker", mock.RealBackedWorker);
      const ac = new AbortController();

      try {
        const promise = generateBatchZip(
          [
            ["a", "https://example.com/a"],
            ["b", "https://example.com/b"],
          ],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          { format: "svg", verifyDecode: false, signal: ac.signal },
        );

        expect(mock.instances).toHaveLength(1);
        const worker = mock.instances[0];
        expect(worker.terminated).toBe(false);

        ac.abort();
        const { zip, results } = await promise;

        expect(zip.byteLength).toBe(0);
        expect(results).toEqual([]);
        expect(worker.terminated).toBe(true);
        expect(worker.posted.some((p) => p.message.type === "abort")).toBe(true);
        expect(worker.responses.some((r) => r.message.type === "vector-batch-done")).toBe(false);
      } finally {
        vi.unstubAllGlobals();
        mock.cleanup();
      }
    });

    it.each(["error-event", "messageerror-event", "error-message"] as const)(
      "rejects and terminates worker on %s during vector-batch run",
      async (failMode) => {
        const mock = await createRealVectorWorkerMock({ failMode });
        vi.stubGlobal("Worker", mock.RealBackedWorker);

        try {
          await expect(
            generateBatchZip(
              [["row-1", "https://example.com/1"]],
              { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
              DEFAULT_STYLE,
              { format: "pdf", verifyDecode: false },
            ),
          ).rejects.toThrow(/worker/i);

          expect(mock.instances).toHaveLength(1);
          expect(mock.instances[0].terminated).toBe(true);
        } finally {
          vi.unstubAllGlobals();
          mock.cleanup();
        }
      },
    );
  });

  describe("security & performance hardening", () => {
    it("strips hundreds of blank whitespace lines in linear time without ReDoS backtracking", () => {
      const evil = "   \r\n".repeat(200) + "sku,url\nA1,https://example.com/1" + "\n   ".repeat(200);
      const t0 = performance.now();
      const parsed = parseBatchTable(evil, true);
      const elapsed = performance.now() - t0;
      expect(parsed.rows).toEqual([["A1", "https://example.com/1"]]);
      expect(elapsed).toBeLessThan(100);
    });

    it("rejects dangerous URI schemes (javascript:, vbscript:, data:text/html) in batch raw mode", () => {
      const mapping: BatchMapping = { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null };
      const r1 = resolveRowPayload(["x1", "javascript:alert(1)"], mapping);
      expect(r1.ok).toBe(false);
      if (!r1.ok) expect(r1.error).toMatch(/unsafe link/i);

      const r2 = resolveRowPayload(["x2", "vbscript:msgbox(1)"], mapping);
      expect(r2.ok).toBe(false);
      if (!r2.ok) expect(r2.error).toMatch(/unsafe link/i);

      const r3 = resolveRowPayload(["x3", "data:text/html,<script>alert(1)</script>"], mapping);
      expect(r3.ok).toBe(false);
      if (!r3.ok) expect(r3.error).toMatch(/unsafe link/i);

      const r4 = resolveRowPayload(["x4", "https://example.com/ok"], mapping);
      expect(r4.ok).toBe(true);
    });

    it("neutralizes spreadsheet formula prefixes in exported CSV cells", () => {
      expect(csvCell("=CMD|' /C calc'!A0")).toMatch(/^"'=CMD/);
      expect(csvCell("+1+1")).toBe(`"'+1+1"`);
      expect(csvCell("-2+3")).toBe(`"'-2+3"`);
      expect(csvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
      expect(csvCell("\t=1+1")).toBe(`"'=1+1"`);
      expect(csvCell("safe-sku-01")).toBe("safe-sku-01");
    });
  });
});
