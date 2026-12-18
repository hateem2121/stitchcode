/* ------------------------------------------------------------------ */
/* QR payload builders — the exact strings encoded into each code      */
/* ------------------------------------------------------------------ */

import { byteLength, type ECLevel } from "./qr";
import { SITE_URL } from "./site";

export type QRType = "url" | "text" | "wifi" | "vcard" | "email" | "sms" | "phone";

export const QR_TYPE_META: Record<QRType, { label: string; short: string }> = {
  url: { label: "Website link", short: "Link" },
  text: { label: "Short message", short: "Text" },
  wifi: { label: "Wi-Fi network", short: "Wi-Fi" },
  vcard: { label: "Contact card", short: "Card" },
  email: { label: "Email draft", short: "Email" },
  sms: { label: "Text message", short: "Message" },
  phone: { label: "Phone call", short: "Phone" },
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

export interface FormState {
  url: string;
  text: string;
  wifi: WifiForm;
  vcard: VCardForm;
  email: EmailForm;
  sms: SmsForm;
  phone: string;
}

export const DEFAULT_FORMS: FormState = {
  url: SITE_URL,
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
};

/* ------------------------- escaping ------------------------------- */

function wifiEscape(v: string): string {
  return v.replace(/([\\;,:"])/g, "\\$1");
}

function vcardEscape(v: string): string {
  return sanitizeText(v)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/([;,])/g, "\\$1");
}

function stripPhoneChars(raw: string): string {
  return raw.replace(/[^\d+]/g, "");
}

function hasValidPhoneDigits(raw: string): boolean {
  return raw.replace(/[^\d]/g, "").length >= 3;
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
      if (v.phone) lines.push(`TEL;TYPE=CELL:${stripPhoneChars(v.phone)}`);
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
      // Sanitize and percent-encode recipient per RFC 6068 to prevent mailto: header/fragment injection
      const safeTo = encodeURIComponent(e.to.trim().replace(/[\r\n]/g, ""))
        .replace(/%40/g, "@")
        .replace(/%2B/g, "+");
      const qs: string[] = [];
      if (e.subject) qs.push(`subject=${encodeURIComponent(e.subject.replace(/[\r\n]/g, ""))}`);
      if (e.body) qs.push(`body=${encodeURIComponent(e.body.replace(/[\r\n]/g, ""))}`);
      return `mailto:${safeTo}${qs.length ? `?${qs.join("&")}` : ""}`;
    }
    case "sms":
      // De-facto SMSTO convention (ZXing/Android) uses the raw message text —
      // percent-encoding makes many readers show literal %20/%0A.
      return `SMSTO:${stripPhoneChars(f.sms.number)}:${f.sms.message}`;
    case "phone":
      return `tel:${stripPhoneChars(f.phone)}`;
  }
}

/* ------------------------- validation ----------------------------- */

// Reject whitespace, URI delimiters (?, &, #, =, %, /, \, ,), and ASCII control characters;
// require valid hostname labels (letters, digits, hyphens, dots) in the domain part.
// eslint-disable-next-line no-control-regex -- rejecting control characters is intentional
const EMAIL_RE = /^[^\s@?&#=%/\\,\u0000-\u001F\u007F]+@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9]$/;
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

function checkCapacity(
  payload: string,
  ec: ECLevel,
  subject: string,
  advice: string,
): string | null {
  const max = MAX_PAYLOAD_BYTES[ec];
  if (byteLength(payload) <= max) return null;
  return `${subject} the ${ec} level's maximum capacity (${max} bytes). ${advice}`;
}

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
      const capacityIssue = checkCapacity(
        u,
        ec,
        "URL exceeds",
        "Shorten the URL or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
    }
    case "text": {
      if (!f.text.trim()) return ["Type something to encode"];
      const capacityIssue = checkCapacity(
        f.text,
        ec,
        "Text exceeds",
        "Shorten the message or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
    }
    case "wifi": {
      const issues: string[] = [];
      if (!f.wifi.ssid.trim()) issues.push("Network name (SSID) is required");
      if (f.wifi.encryption !== "nopass" && !f.wifi.password)
        issues.push("Password required for WPA / WEP");

      const capacityIssue = checkCapacity(
        buildPayload("wifi", f),
        ec,
        "WiFi credentials exceed",
        "Use shorter SSID/password or lower the Safety level.",
      );
      if (capacityIssue) issues.push(capacityIssue);
      return issues;
    }
    case "vcard": {
      if (!f.vcard.firstName.trim() && !f.vcard.lastName.trim())
        return ["Add at least a first or last name"];
      if (f.vcard.email && !EMAIL_RE.test(f.vcard.email.trim()))
        return ["The contact email looks invalid"];
      if (f.vcard.website.trim()) {
        const u = normalizeUrl(f.vcard.website);
        if (!u) return ["Website URLs start with http:// or https://"];
        // eslint-disable-next-line no-control-regex -- rejecting control characters in URLs
        if (/\s|[\u0000-\u001F\u007F]/.test(u) || !isValidHref(u)) {
          return ["The contact website doesn't parse as a valid URL"];
        }
      }

      const capacityIssue = checkCapacity(
        buildPayload("vcard", f),
        ec,
        "Contact card exceeds",
        "Remove some fields or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
    }
    case "email": {
      if (!f.email.to.trim()) return ["Recipient address is required"];
      if (!EMAIL_RE.test(f.email.to.trim())) return ["Recipient isn't a valid email"];

      const capacityIssue = checkCapacity(
        buildPayload("email", f),
        ec,
        "Email draft exceeds",
        "Shorten subject/body or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
    }
    case "sms": {
      if (!hasValidPhoneDigits(f.sms.number)) return ["Enter a valid phone number"];

      const capacityIssue = checkCapacity(
        buildPayload("sms", f),
        ec,
        "Message exceeds",
        "Shorten the text or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
    }
    case "phone": {
      if (!hasValidPhoneDigits(f.phone)) return ["Enter a valid phone number"];

      const capacityIssue = checkCapacity(
        buildPayload("phone", f),
        ec,
        "Phone number exceeds",
        "Shorten the number or lower the Safety level.",
      );
      return capacityIssue ? [capacityIssue] : [];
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
  }
}
