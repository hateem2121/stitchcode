/**
 * Standalone, zero-dependency WinAnsi text sanitization helpers for PDF 1.4
 * Type 1 `/WinAnsiEncoding` strings. Kept separate from `pdf.ts` so UI
 * caption validation can run synchronously without pulling the vector PDF
 * writer into the initial bundle.
 */

function isWinAnsiPrintable(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff);
}

export function stripUnsupportedPdfChars(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (isWinAnsiPrintable(ch)) out += ch;
  }
  return out;
}

/**
 * Sanitizes text for PDF 1.4 Type 1 `/WinAnsiEncoding` strings and escapes
 * PDF string delimiters `(`, `)`, and `\`. Characters outside Latin-1
 * printable range (`0x20–0x7E`, `0xA0–0xFF`) are dropped cleanly and flagged.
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
    if (!isWinAnsiPrintable(ch)) {
      hadUnsupportedChars = true;
      continue;
    }
    charCount++;
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else out += ch;
  }
  return { text: out, charCount, hadUnsupportedChars };
}
