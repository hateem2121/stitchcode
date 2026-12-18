import { describe, it, expect } from "vitest";
import {
  buildSampleCsv,
  detectCsvHeader,
  escapeCsvField,
  parseCsv,
  stringifyCsv,
} from "./csv";
import type { QRType } from "./payloads";

describe("RFC 4180 CSV parser", () => {
  it("strips UTF-8 BOM and parses simple rows", () => {
    const raw = "\uFEFFurl,filename\r\nhttps://example.com/1,badge-1\r\nhttps://example.com/2,badge-2\r\n";
    const rows = parseCsv(raw);
    expect(rows).toEqual([
      ["url", "filename"],
      ["https://example.com/1", "badge-1"],
      ["https://example.com/2", "badge-2"],
    ]);
  });

  it("handles quoted fields, embedded commas, escaped quotes, and embedded newlines", () => {
    const raw = [
      'text,label',
      '"Hello, ""world""",greeting-1',
      '"Line 1\nLine 2, still quoted","label, with comma"',
    ].join("\n");
    const rows = parseCsv(raw);
    expect(rows).toEqual([
      ["text", "label"],
      ['Hello, "world"', "greeting-1"],
      ["Line 1\nLine 2, still quoted", "label, with comma"],
    ]);
  });

  it("skips blank and whitespace-only lines across LF, CRLF, and CR endings", () => {
    const raw = "\n\r\n  ,  \rhttps://a.com,a\r\n\r\nhttps://b.com,b\n   \n";
    const rows = parseCsv(raw);
    expect(rows).toEqual([
      ["https://a.com", "a"],
      ["https://b.com", "b"],
    ]);
  });

  it("detects header rows vs headerless data rows", () => {
    const withHeader = detectCsvHeader([
      ["URL", "Filename"],
      ["https://a.com", "a"],
    ]);
    expect(withHeader.hasHeader).toBe(true);
    expect(withHeader.headers).toEqual(["URL", "Filename"]);
    expect(withHeader.dataRows).toEqual([["https://a.com", "a"]]);

    const withoutHeader = detectCsvHeader([
      ["https://a.com", "badge-a"],
      ["https://b.com", "badge-b"],
    ]);
    expect(withoutHeader.hasHeader).toBe(false);
    expect(withoutHeader.headers).toEqual(["Column 1", "Column 2"]);
    expect(withoutHeader.dataRows).toHaveLength(2);
  });

  it("escapes and round-trips RFC 4180 CSV strings", () => {
    const original = [
      ["row", "filename", "payload", "status"],
      ["1", "badge-1.png", 'https://example.com/?a=1,2&b="hi"', "exported"],
    ];
    const serialized = stringifyCsv(original);
    expect(escapeCsvField('a,"b"')).toBe('"a,""b"""');
    expect(parseCsv(serialized)).toEqual(original);
  });

  it("builds valid parseable sample CSV templates for all QR types", () => {
    const types: QRType[] = ["url", "text", "wifi", "vcard", "email", "sms", "phone"];
    for (const t of types) {
      const csv = buildSampleCsv(t);
      const rows = parseCsv(csv);
      expect(rows.length).toBeGreaterThanOrEqual(3);
      const detected = detectCsvHeader(rows);
      expect(detected.hasHeader).toBe(true);
    }
  });
});
