import { describe, it, expect, vi } from "vitest";
import { Zip, ZipDeflate, ZipPassThrough, unzipSync, strFromU8 } from "fflate";
import { DEFAULT_STYLE } from "./style";
import { validateGs1Fields } from "./payloads";
import * as decodeMod from "./decode";
import * as qrMod from "./qr";
import * as pdfMod from "./pdf";
import type { BatchZipWorkerRequest, BatchZipWorkerResponse } from "./batchZip.worker";
import {
  BATCH_MAX_ROWS,
  detectBatchMapping,
  normalizeWifiEncryption,
  normalizeWifiHidden,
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
        private zipStream: Zip | null = null;
        private chunks: Uint8Array[] = [];
        private totalBytes = 0;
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
          if (message.type === "init" && options?.throwOnInitPost) {
            throw new Error("Failed to post init");
          }
          this.posted.push({ message, transfer });

          if (message.type === "init") {
            this.chunks = [];
            this.totalBytes = 0;
            this.zipStream = new Zip((_err, chunk) => {
              if (chunk.byteLength > 0) {
                this.chunks.push(chunk);
                this.totalBytes += chunk.byteLength;
              }
            });
            return;
          }

          if (message.type === "abort") {
            this.zipStream = null;
            this.chunks = [];
            this.totalBytes = 0;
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
              const entry =
                message.mode === "deflate"
                  ? new ZipDeflate(message.name, { level: 6 })
                  : new ZipPassThrough(message.name);
              this.zipStream.add(entry);
              entry.push(bytes, true);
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
              this.zipStream.end();
              const out = new Uint8Array(this.totalBytes);
              let offset = 0;
              for (const chunk of this.chunks) {
                out.set(chunk, offset);
                offset += chunk.byteLength;
              }
              this.zipStream = null;
              this.chunks = [];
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
      const { MockZipWorker, instances } = createMockWorkerClass();
      vi.stubGlobal("Worker", MockZipWorker);

      try {
        const { zip } = await generateBatchZip(
          [["slice-row", "https://example.com/slice"]],
          { mode: "raw", payloadCol: 1, filenameCol: 0, captionCol: null },
          DEFAULT_STYLE,
          { format: "pdf", verifyDecode: false },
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
        pdfSpy.mockRestore();
      }
    });

    it("enforces bounded backpressure (at most 4 unacknowledged entries in flight)", async () => {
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
          verifyDecode: false,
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
      }
    });

    it("posts abort and terminates worker immediately when AbortSignal fires", async () => {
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
          verifyDecode: false,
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
      }
    });

    it.each(["error-event", "messageerror-event", "error-message"] as const)(
      "rejects and terminates worker on %s",
      async (failMode) => {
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
              verifyDecode: false,
            }),
          ).rejects.toThrow(/worker|compression/i);
          expect(instances).toHaveLength(1);
          expect(instances[0].terminated).toBe(true);
        } finally {
          vi.unstubAllGlobals();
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

  describe("vCard and Wi-Fi batch modes", () => {
    it("normalizes Wi-Fi encryption aliases and hidden flags with safe fallbacks", () => {
      expect(normalizeWifiEncryption("wpa")).toBe("WPA");
      expect(normalizeWifiEncryption("WPA2")).toBe("WPA");
      expect(normalizeWifiEncryption("wpa3")).toBe("WPA");
      expect(normalizeWifiEncryption("wep")).toBe("WEP");
      expect(normalizeWifiEncryption("nopass")).toBe("nopass");
      expect(normalizeWifiEncryption("none")).toBe("nopass");
      expect(normalizeWifiEncryption("OPEN")).toBe("nopass");
      expect(normalizeWifiEncryption("", "WEP")).toBe("WEP");
      expect(normalizeWifiEncryption(undefined, "nopass")).toBe("nopass");
      expect(normalizeWifiEncryption("unknown-proto", "WPA")).toBe("WPA");

      expect(normalizeWifiHidden("true")).toBe(true);
      expect(normalizeWifiHidden("TRUE")).toBe(true);
      expect(normalizeWifiHidden("1")).toBe(true);
      expect(normalizeWifiHidden("yes")).toBe(true);
      expect(normalizeWifiHidden("Yes")).toBe(true);
      expect(normalizeWifiHidden("false")).toBe(false);
      expect(normalizeWifiHidden("0")).toBe(false);
      expect(normalizeWifiHidden("no")).toBe(false);
      expect(normalizeWifiHidden("")).toBe(false);
      expect(normalizeWifiHidden(undefined)).toBe(false);
    });

    it("auto-detects headers for vCard, Wi-Fi, GS1, and raw modes including common aliases", () => {
      const vcardStandard = detectBatchMapping(
        ["first_name", "last_name", "org", "title", "phone", "email", "website", "caption"],
        "vcard",
      );
      expect(vcardStandard).toMatchObject({
        mode: "vcard",
        vcardFirstNameCol: 0,
        vcardLastNameCol: 1,
        vcardOrgCol: 2,
        vcardTitleCol: 3,
        vcardPhoneCol: 4,
        vcardEmailCol: 5,
        vcardWebsiteCol: 6,
        filenameCol: 0,
        captionCol: 7,
      });

      const vcardAliases = detectBatchMapping(
        ["Given Name", "Surname", "Company", "Role", "Mobile", "E-mail", "Homepage", "Filename"],
        "vcard",
      );
      expect(vcardAliases).toMatchObject({
        vcardFirstNameCol: 0,
        vcardLastNameCol: 1,
        vcardOrgCol: 2,
        vcardTitleCol: 3,
        vcardPhoneCol: 4,
        vcardEmailCol: 5,
        vcardWebsiteCol: 6,
        filenameCol: 7,
      });

      const wifiStandard = detectBatchMapping(
        ["ssid", "password", "encryption", "hidden", "caption"],
        "wifi",
      );
      expect(wifiStandard).toMatchObject({
        mode: "wifi",
        wifiSsidCol: 0,
        wifiPasswordCol: 1,
        wifiEncryptionCol: 2,
        wifiHiddenCol: 3,
        filenameCol: 0,
        captionCol: 4,
      });

      const wifiAliases = detectBatchMapping(
        ["Network Name", "Passphrase", "Security", "Is Hidden"],
        "wifi",
      );
      expect(wifiAliases).toMatchObject({
        wifiSsidCol: 0,
        wifiPasswordCol: 1,
        wifiEncryptionCol: 2,
        wifiHiddenCol: 3,
        filenameCol: 0,
      });

      const gs1Standard = detectBatchMapping(
        ["gtin", "variant", "lot", "serial", "expiry", "caption"],
        "gs1",
      );
      expect(gs1Standard).toMatchObject({
        mode: "gs1",
        gs1GtinCol: 0,
        gs1CpvCol: 1,
        gs1LotCol: 2,
        gs1SerialCol: 3,
        gs1ExpiryCol: 4,
        filenameCol: 3,
        captionCol: 5,
      });

      const rawStandard = detectBatchMapping(["sku", "url", "caption"], "raw");
      expect(rawStandard).toMatchObject({
        mode: "raw",
        payloadCol: 1,
        filenameCol: 0,
        captionCol: 2,
      });
    });

    it("resolves and validates vCard rows including EC-level capacity overflows", () => {
      const mapping: BatchMapping = {
        mode: "vcard",
        payloadCol: 0,
        filenameCol: 0,
        captionCol: null,
        vcardFirstNameCol: 0,
        vcardLastNameCol: 1,
        vcardOrgCol: 2,
        vcardTitleCol: 3,
        vcardPhoneCol: 4,
        vcardEmailCol: 5,
        vcardWebsiteCol: 6,
      };

      const valid = resolveRowPayload(
        ["Ada", "Lovelace", "Code, Club", "Chief Inventor", "+44 20 7946 0000", "ada@codeclub.io", "codeclub.io"],
        mapping,
        "M",
      );
      expect(valid.ok).toBe(true);
      if (valid.ok) {
        expect(valid.payload).toContain("BEGIN:VCARD\nVERSION:3.0\n");
        expect(valid.payload).toContain("N:Lovelace;Ada;;;");
        expect(valid.payload).toContain("FN:Ada Lovelace");
        expect(valid.payload).toContain("ORG:Code\\, Club");
        expect(valid.payload).toContain("TEL;TYPE=CELL:+442079460000");
        expect(valid.payload).toContain("EMAIL:ada@codeclub.io");
        expect(valid.payload).toContain("URL:https://codeclub.io");
        expect(valid.payload).toContain("END:VCARD");
      }

      const missingName = resolveRowPayload(["", "", "Org", "Title", "", "ok@example.com", ""], mapping, "M");
      expect(missingName).toEqual({ ok: false, error: "Add at least a first or last name" });

      const badEmail = resolveRowPayload(["Ada", "Lovelace", "", "", "", "not-an-email", ""], mapping, "M");
      expect(badEmail).toEqual({ ok: false, error: "The contact email looks invalid" });

      const badWebsite = resolveRowPayload(["Ada", "Lovelace", "", "", "", "", "javascript:alert(1)"], mapping, "M");
      expect(badWebsite).toEqual({ ok: false, error: "Website URLs start with http:// or https://" });

      // Exceeds level H capacity (1273 bytes) while still fitting under L (2953 bytes)
      const hugeOrg = "A".repeat(1400);
      const overflowH = resolveRowPayload(["Ada", "Lovelace", hugeOrg, "", "", "", ""], mapping, "H");
      expect(overflowH.ok).toBe(false);
      if (!overflowH.ok) expect(overflowH.error).toMatch(/maximum capacity/i);

      const fitsL = resolveRowPayload(["Ada", "Lovelace", hugeOrg, "", "", "", ""], mapping, "L");
      expect(fitsL.ok).toBe(true);
    });

    it("resolves and validates Wi-Fi rows with default encryption fallback and EC capacity checks", () => {
      const mapping: BatchMapping = {
        mode: "wifi",
        payloadCol: 0,
        filenameCol: 0,
        captionCol: null,
        wifiSsidCol: 0,
        wifiPasswordCol: 1,
        wifiEncryptionCol: 2,
        wifiHiddenCol: 3,
        wifiDefaultEncryption: "WPA",
      };

      const wpaRow = resolveRowPayload(["Suite-101", "Pass;word", "wpa2", "yes"], mapping, "M");
      expect(wpaRow).toEqual({
        ok: true,
        payload: "WIFI:T:WPA;S:Suite-101;P:Pass\\;word;H:true;;",
      });

      const openRow = resolveRowPayload(["Lobby-Open", "", "open", "false"], mapping, "M");
      expect(openRow).toEqual({
        ok: true,
        payload: "WIFI:T:nopass;S:Lobby-Open;;",
      });

      // Blank encryption cell falls back to wifiDefaultEncryption ("nopass" here)
      const fallbackOpen = resolveRowPayload(
        ["Cafe-Guest", "", "", ""],
        { ...mapping, wifiDefaultEncryption: "nopass" },
        "M",
      );
      expect(fallbackOpen).toEqual({
        ok: true,
        payload: "WIFI:T:nopass;S:Cafe-Guest;;",
      });

      const missingSsid = resolveRowPayload(["", "Secret123", "WPA", "false"], mapping, "M");
      expect(missingSsid).toEqual({ ok: false, error: "Network name (SSID) is required" });

      const missingPass = resolveRowPayload(["Suite-102", "", "WPA", "false"], mapping, "M");
      expect(missingPass).toEqual({ ok: false, error: "Password required for WPA / WEP" });

      const overflowH = resolveRowPayload(["Net", "p".repeat(1400), "WPA", "false"], mapping, "H");
      expect(overflowH.ok).toBe(false);
      if (!overflowH.ok) expect(overflowH.error).toMatch(/maximum capacity/i);
    });

    it("generates vCard ZIP archive and records primary identifier and exact error for failed rows", async () => {
      const rows = [
        ["Ada", "Lovelace", "Code Club", "Chief Inventor", "+44 20 7946 0000", "ada@codeclub.io", "https://codeclub.io"],
        ["", "", "No Name Co", "Dev", "", "noname@example.com", ""],
        ["Grace", "Hopper", "Naval Lab", "Admiral", "", "bad-email", ""],
      ];
      const mapping = detectBatchMapping(
        ["first_name", "last_name", "org", "title", "phone", "email", "website"],
        "vcard",
      );

      const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
        format: "svg",
        verifyDecode: false,
      });

      expect(results).toHaveLength(3);
      expect(results[0].status).toBe("ok");
      expect(results[0].payload).toContain("BEGIN:VCARD");
      expect(results[1].status).toBe("error");
      expect(results[1].payload).toBe("");
      expect(results[1].error).toBe("Add at least a first or last name");
      expect(results[2].status).toBe("error");
      expect(results[2].payload).toBe("Grace Hopper");
      expect(results[2].error).toBe("The contact email looks invalid");

      const entries = unzipSync(zip);
      expect(Object.keys(entries).sort()).toEqual(["Ada.svg", "manifest.csv"]);
      const manifest = strFromU8(entries["manifest.csv"]);
      expect(manifest).toContain("Grace Hopper");
      expect(manifest).toContain("The contact email looks invalid");
      expect(manifest).toContain("Add at least a first or last name");
    });

    it("generates Wi-Fi ZIP archive and records SSID identifier and exact error for failed rows", async () => {
      const rows = [
        ["Suite-101", "SunnyStay2027", "WPA", "false"],
        ["Suite-102", "", "WPA", "false"],
        ["", "NoSsidPass", "WPA", "false"],
        ["Lobby-Open", "", "none", "true"],
      ];
      const mapping = detectBatchMapping(["ssid", "password", "encryption", "hidden"], "wifi");

      const { zip, results } = await generateBatchZip(rows, mapping, DEFAULT_STYLE, {
        format: "svg",
        verifyDecode: false,
      });

      expect(results).toHaveLength(4);
      expect(results[0]).toMatchObject({
        status: "ok",
        payload: "WIFI:T:WPA;S:Suite-101;P:SunnyStay2027;;",
      });
      expect(results[1]).toMatchObject({
        status: "error",
        payload: "Suite-102",
        error: "Password required for WPA / WEP",
      });
      expect(results[2]).toMatchObject({
        status: "error",
        payload: "",
        error: "Network name (SSID) is required",
      });
      expect(results[3]).toMatchObject({
        status: "ok",
        payload: "WIFI:T:nopass;S:Lobby-Open;H:true;;",
      });

      const entries = unzipSync(zip);
      expect(Object.keys(entries).sort()).toEqual(["Lobby-Open.svg", "Suite-101.svg", "manifest.csv"]);
      const manifest = strFromU8(entries["manifest.csv"]);
      expect(manifest).toContain("Suite-102");
      expect(manifest).toContain("Password required for WPA / WEP");
      expect(manifest).toContain("Network name (SSID) is required");
    });
  });
});
