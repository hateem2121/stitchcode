/* ------------------------------------------------------------------ */
/* QR payload builders — the exact strings encoded into each code      */
/* ------------------------------------------------------------------ */

import type { ECLevel } from "./qr";

export type QRType = "url" | "text" | "wifi" | "vcard" | "email" | "sms" | "phone" | "gs1";

export const QR_TYPE_META: Record<QRType, { label: string; short: string }> = {
  url: { label: "Website link", short: "Link" },
  text: { label: "Short message", short: "Text" },
  wifi: { label: "Wi-Fi network", short: "Wi-Fi" },
  vcard: { label: "Contact card", short: "Card" },
  email: { label: "Email draft", short: "Email" },
  sms: { label: "Text message", short: "Message" },
  phone: { label: "Phone call", short: "Phone" },
  gs1: { label: "GS1 Digital Link", short: "GS1" },
};

export interface WifiForm {
  ssid: string;
  password: string;
  encryption: "WPA" | "WEP" | "nopass";
  hidden: boolean;
}

export interface VCardForm {
  firstName: string;
  lastName: string;
  org: string;
  title: string;
  phone: string;
  email: string;
  website: string;
}

export interface EmailForm {
  to: string;
  subject: string;
  body: string;
}

export interface SmsForm {
  number: string;
  message: string;
}

/** GS1 Digital Link URI Syntax 1.6/1.7 (Sunrise 2027 retail & apparel tags). */
export interface Gs1Form {
  /** brand resolver domain, e.g. id.runapparel.com */
  domain: string;
  /** GTIN-8, GTIN-12 (UPC), GTIN-13 (EAN), or GTIN-14 */
  gtin: string;
  /** optional Consumer Product Variant — AI (22) */
  cpv: string;
  /** optional Batch / Lot — AI (10) */
  lot: string;
  /** optional Serial Number — AI (21) */
  serial: string;
  /** optional Expiry Date (YYYY-MM-DD or YYMMDD) — AI (17) */
  expiry: string;
}

export interface FormState {
  url: string;
  text: string;
  wifi: WifiForm;
  vcard: VCardForm;
  email: EmailForm;
  sms: SmsForm;
  phone: string;
  gs1: Gs1Form;
}

export const DEFAULT_FORMS: FormState = {
  url: "https://stitchcode.run",
  text: "",
  wifi: { ssid: "", password: "", encryption: "WPA", hidden: false },
  vcard: {
    firstName: "",
    lastName: "",
    org: "",
    title: "",
    phone: "",
    email: "",
    website: "",
  },
  email: { to: "", subject: "", body: "" },
  sms: { number: "", message: "" },
  phone: "",
  gs1: {
    domain: "id.runapparel.com",
    gtin: "",
    cpv: "",
    lot: "",
    serial: "",
    expiry: "",
  },
};

/* ------------------------- escaping ------------------------------- */

function wifiEscape(v: string): string {
  return v.replace(/([\\;,:"])/g, "\\$1");
}

function vcardEscape(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([;,])/g, "\\$1");
}

export function normalizeUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  // Only allow http/https schemes to prevent javascript: and other dangerous protocols
  if (/^https?:\/\//i.test(v)) return v;
  // Reject any explicit non-http(s) scheme including data:, javascript:, etc.
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return "";
  // Default to https for bare domains
  return `https://${v}`;
}

/**
 * Sanitize text payload to prevent potential XSS when rendered in SVG.
 * While the SVG renderer escapes HTML entities, this provides defense-in-depth.
 * Keeps \n \r \t — multi-line text payloads are legitimate QR content.
 */
export function sanitizeText(text: string): string {
  // eslint-disable-next-line no-control-regex -- stripping control characters is the purpose of this sanitizer
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

/* ------------------------- GS1 Digital Link ----------------------- */

/** Standard GS1 Mod-10 check digit (weights 3, 1 alternating from rightmost data digit). */
export function gs1CheckDigit(digitsWithoutCheck: string): number {
  let sum = 0;
  for (let i = digitsWithoutCheck.length - 1, pos = 0; i >= 0; i--, pos++) {
    const d = digitsWithoutCheck.charCodeAt(i) - 48;
    sum += d * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

export type GtinResult =
  | { ok: true; gtin14: string }
  | { ok: false; reason: string; expectedCheckDigit?: number };

/** Validates a GTIN-8, GTIN-12, GTIN-13, or GTIN-14 and pads to 14 digits per GS1 AI (01). */
export function normalizeGtin14(raw: string): GtinResult {
  const digits = raw.replace(/[\s-]/g, "");
  if (!digits) return { ok: false, reason: "Enter a GTIN (8, 12, 13, or 14 digits)" };
  if (!/^\d+$/.test(digits)) return { ok: false, reason: "GTIN must contain digits only" };
  if (![8, 12, 13, 14].includes(digits.length)) {
    return {
      ok: false,
      reason: `GTIN must be 8, 12, 13, or 14 digits (got ${digits.length})`,
    };
  }
  const body = digits.slice(0, -1);
  const actual = Number(digits.slice(-1));
  const expected = gs1CheckDigit(body);
  if (actual !== expected) {
    return {
      ok: false,
      reason: `GTIN check digit mismatch — last digit should be ${expected}, not ${actual}`,
      expectedCheckDigit: expected,
    };
  }
  return { ok: true, gtin14: digits.padStart(14, "0") };
}

function formatGs1Expiry(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1].slice(2)}${iso[2]}${iso[3]}`;
  if (/^\d{6}$/.test(v)) return v;
  return "";
}

/**
 * Builds a GS1 Digital Link URI (Syntax 1.6/1.7) in strict path order:
 * `https://<domain>/01/<gtin14>[/22/<cpv>][/10/<lot>][/21/<serial>][?17=<YYMMDD>]`
 */
export function buildGs1DigitalLink(g: Gs1Form): string {
  const base = normalizeUrl(g.domain).replace(/\/+$/, "");
  const gtin = normalizeGtin14(g.gtin);
  if (!base || !gtin.ok) return "";
  let path = `/01/${gtin.gtin14}`;
  const cpv = sanitizeText(g.cpv).trim();
  const lot = sanitizeText(g.lot).trim();
  const serial = sanitizeText(g.serial).trim();
  if (cpv) path += `/22/${encodeURIComponent(cpv)}`;
  if (lot) path += `/10/${encodeURIComponent(lot)}`;
  if (serial) path += `/21/${encodeURIComponent(serial)}`;
  const exp = formatGs1Expiry(g.expiry);
  const qs = exp ? `?17=${exp}` : "";
  return `${base}${path}${qs}`;
}

/* ------------------------- builders ------------------------------- */

export function buildPayload(type: QRType, f: FormState): string {
  switch (type) {
    case "url":
      return normalizeUrl(f.url);
    case "text":
      // Sanitize control characters from text payload
      return sanitizeText(f.text);
    case "wifi": {
      const w = f.wifi;
      const pass =
        w.encryption === "nopass" ? "" : `P:${wifiEscape(w.password)};`;
      const hidden = w.hidden ? "H:true;" : "";
      return `WIFI:T:${w.encryption === "nopass" ? "nopass" : w.encryption};S:${wifiEscape(
        w.ssid,
      )};${pass}${hidden};`;
    }
    case "vcard": {
      const v = f.vcard;
      const lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:${vcardEscape(v.lastName)};${vcardEscape(v.firstName)};;;`,
        `FN:${vcardEscape(`${v.firstName} ${v.lastName}`.trim())}`,
      ];
      if (v.org) lines.push(`ORG:${vcardEscape(v.org)}`);
      if (v.title) lines.push(`TITLE:${vcardEscape(v.title)}`);
      if (v.phone) lines.push(`TEL;TYPE=CELL:${v.phone.replace(/[^\d+]/g, "")}`);
      if (v.email) lines.push(`EMAIL:${vcardEscape(v.email.trim())}`);
      if (v.website) {
        const u = normalizeUrl(v.website);
        if (u) lines.push(`URL:${vcardEscape(u)}`);
      }
      lines.push("END:VCARD");
      return lines.join("\n");
    }
    case "email": {
      const e = f.email;
      // Sanitize recipient to prevent header injection
      const safeTo = e.to.trim().replace(/[\r\n]/g, "");
      const qs: string[] = [];
      if (e.subject) qs.push(`subject=${encodeURIComponent(e.subject.replace(/[\r\n]/g, ""))}`);
      if (e.body) qs.push(`body=${encodeURIComponent(e.body.replace(/[\r\n]/g, ""))}`);
      return `mailto:${safeTo}${qs.length ? `?${qs.join("&")}` : ""}`;
    }
    case "sms":
      // De-facto SMSTO convention (ZXing/Android) uses the raw message text —
      // percent-encoding makes many readers show literal %20/%0A.
      return `SMSTO:${f.sms.number.replace(/[^\d+]/g, "")}:${f.sms.message}`;
    case "phone":
      return `tel:${f.phone.replace(/[^\d+]/g, "")}`;
    case "gs1":
      return buildGs1DigitalLink(f.gs1);
  }
}

/* ------------------------- validation ----------------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/**
 * QR Code capacity limits (bytes) for Version 40 at each error correction level.
 * Based on ISO/IEC 18004 specifications — maximum byte-mode capacity.
 */
const MAX_PAYLOAD_BYTES: Record<ECLevel, number> = {
  L: 2953, // Low (~7% recovery)
  M: 2331, // Medium (~15% recovery)
  Q: 1725, // High (~25% recovery)
  H: 1273, // Max (~30% recovery) - recommended for logo inlays
};

/** Returns a list of blocking problems. Empty = payload is encodeable.
 *  Capacity is checked against the SELECTED error-correction level — a
 *  payload that fits at L may not fit at H, and the preview must say so
 *  instead of silently failing to render. */
export function validate(type: QRType, f: FormState, ec: ECLevel = "L"): string[] {
  switch (type) {
    case "url": {
      if (!f.url.trim()) return ["Enter a destination URL"];
      const u = normalizeUrl(f.url);
      if (!u) return ["URLs start with http:// or https://"];
      if (/\s/.test(u) || !isValidHref(u)) {
        return ["That doesn't parse as a valid URL"];
      }
      const bytes = new TextEncoder().encode(u).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `URL exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the URL or lower the Safety level.`,
        ];
      }
      return [];
    }
    case "text": {
      if (!f.text.trim()) return ["Type something to encode"];
      const bytes = new TextEncoder().encode(f.text).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `Text exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the message or lower the Safety level.`,
        ];
      }
      return [];
    }
    case "wifi": {
      const issues: string[] = [];
      if (!f.wifi.ssid.trim()) issues.push("Network name (SSID) is required");
      if (f.wifi.encryption !== "nopass" && !f.wifi.password)
        issues.push("Password required for WPA / WEP");

      const testPayload = buildPayload("wifi", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        issues.push(
          `WiFi credentials exceed the ${ec} level's maximum capacity. Use shorter SSID/password or lower the Safety level.`,
        );
      }
      return issues;
    }
    case "vcard": {
      if (!f.vcard.firstName.trim() && !f.vcard.lastName.trim())
        return ["Add at least a first or last name"];
      if (f.vcard.email && !EMAIL_RE.test(f.vcard.email.trim()))
        return ["The contact email looks invalid"];

      const testPayload = buildPayload("vcard", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `Contact card exceeds the ${ec} level's maximum capacity. Remove some fields or lower the Safety level.`,
        ];
      }
      return [];
    }
    case "email": {
      if (!f.email.to.trim()) return ["Recipient address is required"];
      if (!EMAIL_RE.test(f.email.to.trim())) return ["Recipient isn't a valid email"];

      const testPayload = buildPayload("email", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `Email draft exceeds the ${ec} level's maximum capacity. Shorten subject/body or lower the Safety level.`,
        ];
      }
      return [];
    }
    case "sms": {
      const digits = f.sms.number.replace(/[^\d]/g, "");
      if (digits.length < 3) return ["Enter a valid phone number"];

      const testPayload = buildPayload("sms", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `Message exceeds the ${ec} level's maximum capacity. Shorten the text or lower the Safety level.`,
        ];
      }
      return [];
    }
    case "phone": {
      const digits = f.phone.replace(/[^\d]/g, "");
      if (digits.length < 3) return ["Enter a valid phone number"];

      const testPayload = buildPayload("phone", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return ["Phone number format exceeds capacity."];
      }
      return [];
    }
    case "gs1": {
      const g = f.gs1;
      const issues: string[] = [];
      if (!g.domain.trim()) {
        issues.push("Enter your brand resolver domain (e.g. id.example.com)");
      } else {
        const u = normalizeUrl(g.domain);
        if (!u || /\s/.test(u) || !isValidHref(u)) {
          issues.push("Resolver domain doesn't parse as a valid URL");
        }
      }
      const gtin = normalizeGtin14(g.gtin);
      if (!gtin.ok) issues.push(gtin.reason);
      if (g.cpv.trim().length > 20) issues.push("Variant (AI 22) must be ≤ 20 characters");
      if (g.lot.trim().length > 20) issues.push("Batch/Lot (AI 10) must be ≤ 20 characters");
      if (g.serial.trim().length > 20) issues.push("Serial (AI 21) must be ≤ 20 characters");
      if (g.expiry.trim() && !formatGs1Expiry(g.expiry)) {
        issues.push("Expiry date must be YYYY-MM-DD or YYMMDD");
      }
      if (issues.length > 0) return issues;
      const uri = buildGs1DigitalLink(g);
      const bytes = new TextEncoder().encode(uri).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        return [
          `GS1 Digital Link exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes).`,
        ];
      }
      return [];
    }
  }
}

/** Structural URL check that still accepts localhost and single-label
 *  intranet hosts (unlike a dotted-host regex). */
function isValidHref(u: string): boolean {
  try {
    new URL(u);
    return true;
  } catch {
    return false;
  }
}

/** One-line human summary used in history entries. */
export function summarize(type: QRType, f: FormState): string {
  switch (type) {
    case "url":
      return normalizeUrl(f.url) || "—";
    case "text":
      return f.text.slice(0, 60) || "—";
    case "wifi":
      return f.wifi.ssid || "—";
    case "vcard":
      return [f.vcard.firstName, f.vcard.lastName].filter(Boolean).join(" ") || "—";
    case "email":
      return f.email.to || "—";
    case "sms":
      return f.sms.number || "—";
    case "phone":
      return f.phone || "—";
    case "gs1": {
      const gtin = normalizeGtin14(f.gs1.gtin);
      return gtin.ok ? `GTIN ${gtin.gtin14}` : f.gs1.gtin || "—";
    }
  }
}
