import { describe, it, expect } from "vitest";
import { parseHistoryBackup, MAX_IMPORT_BYTES } from "./historyImport";
import { DEFAULT_FORMS } from "./payloads";
import { DEFAULT_STYLE } from "./style";
import { encryptBackupJson, decryptBackupJson } from "./crypto";

function makeValidRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "rec-1",
    ts: 1735000000000,
    type: "url",
    forms: DEFAULT_FORMS,
    style: DEFAULT_STYLE,
    payload: "https://example.com/tag",
    ...overrides,
  };
}

describe("parseHistoryBackup & encrypted backups", () => {
  it("parses valid v1 wrapped backups and plain arrays cleanly", () => {
    const v1 = JSON.stringify({
      version: 1,
      exportedAt: "2026-01-01T00:00:00Z",
      items: [makeValidRecord({ label: "Main hangtag", pinned: true })],
    });
    const res1 = parseHistoryBackup(v1);
    expect(res1.ok).toBe(true);
    if (res1.ok) {
      expect(res1.items).toHaveLength(1);
      expect(res1.items[0].label).toBe("Main hangtag");
      expect(res1.items[0].pinned).toBe(true);
      expect(res1.skipped).toBe(0);
    }

    const res2 = parseHistoryBackup(JSON.stringify([makeValidRecord({ id: "rec-2" })]));
    expect(res2.ok).toBe(true);
    if (res2.ok) {
      expect(res2.items[0].id).toBe("rec-2");
    }
  });

  it("rejects empty files, invalid JSON, non-backup objects, and files > 10 MB", () => {
    expect(parseHistoryBackup("").ok).toBe(false);
    expect(parseHistoryBackup("{bad json").ok).toBe(false);
    expect(parseHistoryBackup(JSON.stringify({ hello: "world" })).ok).toBe(false);
    expect(parseHistoryBackup("x".repeat(MAX_IMPORT_BYTES + 1)).ok).toBe(false);
  });

  it("skips malformed items safely without crashing and clamps style bounds", () => {
    const mixed = JSON.stringify({
      items: [
        null,
        { id: "missing-payload", type: "url", forms: DEFAULT_FORMS, style: DEFAULT_STYLE },
        { id: "bad-type", type: "script", payload: "hi", forms: DEFAULT_FORMS, style: DEFAULT_STYLE },
        makeValidRecord({
          id: "good-1",
          style: {
            ...DEFAULT_STYLE,
            fg: "not-a-color",
            exportPx: 999999,
            margin: -50,
            logo: "https://evil.example/tracker.png",
          },
        }),
      ],
    });
    const res = parseHistoryBackup(mixed);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.items).toHaveLength(1);
      expect(res.skipped).toBe(3);
      // Remote logo URL stripped (no network fetch possible)
      expect(res.items[0].style.logo).toBeNull();
      // Out-of-bounds values clamped safely
      expect(res.items[0].style.fg).toBe(DEFAULT_STYLE.fg);
      expect(res.items[0].style.margin).toBe(0);
      expect(res.items[0].style.exportPx).toBeLessThanOrEqual(4096);
    }
  });

  it("re-sanitizes imported SVG logo data URLs to strip scripts and remote hrefs", () => {
    const evilSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
      "<script>alert(1)</script>" +
      '<image href="https://evil.example/ping.png" width="10" height="10"/>' +
      '<rect width="10" height="10" fill="#000"/>' +
      "</svg>";
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(evilSvg)}`;

    const res = parseHistoryBackup(
      JSON.stringify([
        makeValidRecord({
          style: { ...DEFAULT_STYLE, logo: dataUrl },
        }),
      ]),
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      const cleaned = decodeURIComponent(res.items[0].style.logo ?? "");
      expect(cleaned).not.toContain("<script");
      expect(cleaned).not.toContain("evil.example");
      expect(cleaned).toContain("<rect");
    }
  });

  it("detects passphrase-encrypted backup envelopes and supports round-trip decrypt", async () => {
    const plain = JSON.stringify({ version: 1, items: [makeValidRecord()] });
    const encrypted = await encryptBackupJson(plain, "correct-horse-battery");

    const detected = parseHistoryBackup(encrypted);
    expect(detected.ok).toBe(false);
    if (!detected.ok) {
      expect(detected.encrypted).toBe(true);
    }

    await expect(decryptBackupJson(encrypted, "wrong-passphrase")).rejects.toThrow();

    const decrypted = await decryptBackupJson(encrypted, "correct-horse-battery");
    const parsed = parseHistoryBackup(decrypted);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.items).toHaveLength(1);
    }
  });
});
