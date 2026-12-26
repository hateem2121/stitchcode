/**
 * WinAnsi (CP1252) caption sanitization shared by PDF 1.4, EPS 3.0, and StylePanel
 * so StylePanel never statically pulls in the vector PDF/EPS print writers.
 */

/** WinAnsi (CP1252) mapping for common typographic characters in 0x80–0x9F. */
const WINANSI_SPECIAL: Record<number, number> = {
  0x20ac: 0x80, // €
  0x2026: 0x85, // …
  0x2030: 0x89, // ‰
  0x2039: 0x8b, // ‹
  0x0152: 0x8c, // Œ
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x2122: 0x99, // ™
  0x203a: 0x9b, // ›
  0x0153: 0x9c, // œ
};

function toWinAnsiCode(ch: string): number | null {
  const cp = ch.codePointAt(0) ?? 0;
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  return WINANSI_SPECIAL[cp] ?? null;
}

export function stripUnsupportedPdfChars(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (toWinAnsiCode(ch) !== null) out += ch;
  }
  return out;
}

/**
 * Sanitizes text for PDF 1.4 Type 1 `/WinAnsiEncoding` strings and escapes
 * PDF string delimiters `(`, `)`, and `\`. Supports ASCII, Latin-1 (0xA0–0xFF),
 * and WinAnsi 0x80–0x9F punctuation (€, —, –, ’, “, ”, ™).
 */
export function sanitizePdfText(raw: string): {
  text: string;
  charCount: number;
  hadUnsupportedChars: boolean;
} {
  let out = "";
  let charCount = 0;
  let hadUnsupportedChars = false;
  for (const ch of raw) {
    const code = toWinAnsiCode(ch);
    if (code === null) {
      hadUnsupportedChars = true;
      continue;
    }
    charCount++;
    const byteChar = String.fromCharCode(code);
    if (byteChar === "\\" || byteChar === "(" || byteChar === ")") out += `\\${byteChar}`;
    else out += byteChar;
  }
  return { text: out, charCount, hadUnsupportedChars };
}
