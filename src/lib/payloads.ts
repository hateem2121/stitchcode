/* ------------------------------------------------------------------ */
/* QR payload builders — the exact strings encoded into each code      */
/* ------------------------------------------------------------------ */

import type { ECLevel } from "./qr";

/** Live starter example URL encoded when the studio first opens (distinct from canonical SEO hosting URL). */
export const DEFAULT_STARTER_URL = "https://github.com/RUN-APPAREL/stitchcode";

export type QRType = "url" | "text" | "wifi" | "vcard" | "email" | "sms" | "phone" | "gs1";

export const QR_TYPE_META: Record<QRType, { short: string }> = {
  url: { short: "Link" },
  text: { short: "Text" },
  wifi: { short: "Wi-Fi" },
  vcard: { short: "Card" },
  email: { short: "Email" },
  sms: { short: "Message" },
  phone: { short: "Phone" },
  gs1: { short: "GS1" },
};

interface WifiForm {
  ssid: string;
  password: string;
  encryption: "WPA" | "SAE" | "WEP" | "nopass";
  hidden: boolean;
}

interface VCardForm {
  firstName: string;
  lastName: string;
  org: string;
  title: string;
  phone: string;
  email: string;
  website: string;
}

interface EmailForm {
  to: string;
  subject: string;
  body: string;
}

interface SmsForm {
  number: string;
  message: string;
}

/** GS1 Digital Link URI Syntax 1.6/1.7 (Sunrise 2027 retail & apparel tags). */
export interface Gs1Form {
  /** brand resolver domain, e.g. id.example.com */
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
  url: DEFAULT_STARTER_URL,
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
    domain: "id.example.com",
    gtin: "",
    cpv: "",
    lot: "",
    serial: "",
    expiry: "",
  },
};

/* ------------------------- escaping ------------------------------- */

function wifiEscape(v: string): string {
  return sanitizeText(v)
    .replace(/[\r\n]/g, "")
    .replace(/([\\;,:"])/g, "\\$1");
}

function sanitizePhone(v: string): string {
  const trimmed = v.trim();
  const hasLeadingPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  return hasLeadingPlus ? `+${digits}` : digits;
}

function vcardEscape(v: string): string {
  return sanitizeText(v)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/([;,])/g, "\\$1");
}

function vcardUrlEscape(v: string): string {
  return sanitizeText(v).replace(/\r\n|\r|\n/g, "\\n");
}

const DANGEROUS_URI_SCHEME_RE = /^\s*(?:javascript|vbscript):|^\s*data\s*:\s*(?:text\/html|image\/svg\+xml)/i;

/** Returns true for executable or HTML/SVG script URI schemes that must never be encoded. */
export function hasDangerousUriScheme(raw: string): boolean {
  return DANGEROUS_URI_SCHEME_RE.test(raw);
}

/** Detects internationalized domain names (punycode `xn--`) that could disguise lookalike phishing links. */
export function detectHomographUrl(raw: string): { asciiHost: string } | null {
  const normalized = normalizeUrl(raw);
  if (!normalized) return null;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    if (host.split(".").some((label) => label.startsWith("xn--"))) {
      return { asciiHost: host };
    }
  } catch {
    /* ignore unparseable partial URLs */
  }
  return null;
}

/** Non-blocking advisory when a WPA/WPA2/WPA3 Wi-Fi password falls outside the standard 8–63 character length. */
export function getWifiPasswordWarning(wifi: WifiForm): string | null {
  if (wifi.encryption !== "WPA" && wifi.encryption !== "SAE") return null;
  const len = wifi.password.length;
  if (len === 0) return null;
  if (len < 8) return "Most Wi-Fi routers require at least 8 characters — double-check your password.";
  if (len > 63) return "Standard WPA/WPA2/WPA3 passwords are at most 63 characters (unless 64-digit hex).";
  return null;
}

export function normalizeUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  // Only allow http/https schemes to prevent javascript: and other dangerous protocols
  if (/^https?:\/\//i.test(v)) return v;
  // Allow bare host:port (e.g. localhost:3000 or example.com:8080/tag) while rejecting
  // explicit non-http(s) URI schemes (javascript:, data:, file:, mailto:, vbscript:).
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(v)) {
    return "";
  }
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

type GtinResult =
  | { ok: true; gtin14: string }
  | { ok: false; reason: string };

/** Validates a GTIN-8, GTIN-12, GTIN-13, or GTIN-14 and pads to 14 digits per GS1 AI (01). */
export function normalizeGtin14(raw: string): GtinResult {
  const digits = raw.replace(/[\s-]/g, "");
  if (!digits) return { ok: false, reason: "Enter a product barcode number (8, 12, 13, or 14 digits)" };
  if (!/^\d+$/.test(digits)) return { ok: false, reason: "Product barcode number must contain digits only" };
  if (![8, 12, 13, 14].includes(digits.length)) {
    return {
      ok: false,
      reason: `Product barcode number must be 8, 12, 13, or 14 digits (got ${digits.length})`,
    };
  }
  const body = digits.slice(0, -1);
  const actual = Number(digits.slice(-1));
  const expected = gs1CheckDigit(body);
  if (actual !== expected) {
    return {
      ok: false,
      reason: `Last barcode digit doesn't match — it should be ${expected}, not ${actual}`,
    };
  }
  return { ok: true, gtin14: digits.padStart(14, "0") };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  d.setUTCFullYear(year);
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/** Validates and formats a GS1 expiry date (`YYYY-MM-DD` or `YYMMDD`) into `YYMMDD`, checking real calendar bounds including leap years. */
export function formatGs1Expiry(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (!isValidCalendarDate(year, month, day)) return "";
    return `${iso[1].slice(2)}${iso[2]}${iso[3]}`;
  }
  const compact = v.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (compact) {
    const year = 2000 + Number(compact[1]);
    const month = Number(compact[2]);
    const day = Number(compact[3]);
    if (!isValidCalendarDate(year, month, day)) return "";
    return v;
  }
  return "";
}

const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DNS_TLD_RE = /^(?:[a-z]{2,}|xn--[a-z0-9-]{1,58}[a-z0-9])$/;

function isValidGs1Hostname(hostname: string): boolean {
  if (!hostname || hostname.length > 253) return false;
  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DNS_LABEL_RE.test(label)) return false;
  }
  return DNS_TLD_RE.test(labels[labels.length - 1]);
}

function formatUrlPartSnippet(part: string, maxLen = 28): string {
  return part.length > maxLen ? `${part.slice(0, maxLen - 1)}…` : part;
}

interface ParsedGs1Domain {
  url: URL;
  hasExplicitScheme: boolean;
  hasCredentials: boolean;
  hasQuery: boolean;
  hasHash: boolean;
}

function parseGs1DomainUrl(raw: string): ParsedGs1Domain | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = normalizeUrl(trimmed);
  if (!normalized || /\s/.test(normalized)) return null;
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const beforeHash = normalized.split("#", 1)[0];
  return {
    url,
    hasExplicitScheme: /^https?:\/\//i.test(trimmed),
    hasCredentials: Boolean(url.username || url.password),
    hasQuery: Boolean(url.search) || beforeHash.includes("?"),
    hasHash: Boolean(url.hash) || normalized.includes("#"),
  };
}

/** Validates a GS1 brand website domain and returns a plain-language error or null when valid. */
export function validateGs1Domain(raw: string): string | null {
  if (!raw.trim()) {
    return "Enter your brand website domain (e.g. id.example.com)";
  }
  const parsed = parseGs1DomainUrl(raw);
  if (!parsed) {
    return "Enter a valid website domain (e.g. id.example.com)";
  }
  const { url, hasCredentials, hasQuery, hasHash } = parsed;
  if (!url.hostname.includes(".")) {
    return "Enter a full domain name with a dot (e.g. id.example.com).";
  }
  if (!isValidGs1Hostname(url.hostname)) {
    return "Enter a valid website domain (e.g. id.example.com).";
  }
  if (hasCredentials) {
    return "Remove the username or password from your brand domain.";
  }
  if (hasQuery && hasHash) {
    return "Remove the query string and hash fragment from your brand domain.";
  }
  if (hasQuery) {
    const snippet = formatUrlPartSnippet(url.search || "?");
    return `Remove the query string (${snippet}) from your brand domain.`;
  }
  if (hasHash) {
    const snippet = formatUrlPartSnippet(url.hash || "#");
    return `Remove the hash fragment (${snippet}) from your brand domain.`;
  }
  return null;
}

/**
 * Derives a clean suggested GS1 base domain (preserving explicit scheme and optional
 * path prefix, without credentials, query string, or hash fragment) when a rejected
 * input still has a valid multi-label DNS host. Returns null if already valid or unfixable.
 */
export function suggestCleanGs1Domain(raw: string): string | null {
  if (validateGs1Domain(raw) === null) return null;
  const parsed = parseGs1DomainUrl(raw);
  if (!parsed || !isValidGs1Hostname(parsed.url.hostname)) return null;
  const cleanPath = parsed.url.pathname.replace(/\/+$/, "");
  const schemePrefix = parsed.hasExplicitScheme ? `${parsed.url.protocol}//` : "";
  const cleaned = `${schemePrefix}${parsed.url.host}${cleanPath}`;
  return validateGs1Domain(cleaned) === null ? cleaned : null;
}

/**
 * Builds a GS1 Digital Link URI (Syntax 1.6/1.7) in strict path order:
 * `https://<domain>/01/<gtin14>[/22/<cpv>][/10/<lot>][/21/<serial>][?17=<YYMMDD>]`
 */
export function buildGs1DigitalLink(g: Gs1Form): string {
  if (validateGs1Domain(g.domain) !== null) return "";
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
      if (v.phone) {
        const cleanPhone = sanitizePhone(v.phone);
        if (/\d/.test(cleanPhone)) lines.push(`TEL;TYPE=CELL:${cleanPhone}`);
      }
      if (v.email) lines.push(`EMAIL:${vcardEscape(v.email.trim())}`);
      if (v.website) {
        const u = normalizeUrl(v.website);
        if (u) lines.push(`URL:${vcardUrlEscape(u)}`);
      }
      lines.push("END:VCARD");
      return lines.join("\n");
    }
    case "email": {
      const e = f.email;
      // Sanitize and percent-encode recipient per RFC 6068 to prevent mailto: header/fragment injection
      const safeTo = encodeURIComponent(sanitizeText(e.to).trim().replace(/[\r\n]/g, ""))
        .replace(/%40/g, "@")
        .replace(/%2B/g, "+");
      const qs: string[] = [];
      if (e.subject) {
        qs.push(`subject=${encodeURIComponent(sanitizeText(e.subject).replace(/[\r\n]/g, ""))}`);
      }
      if (e.body) {
        // RFC 6068 §2: preserve line breaks in mailto: body as %0D%0A (CRLF)
        const normalizedBody = sanitizeText(e.body).replace(/\r\n|\r|\n/g, "\r\n");
        qs.push(`body=${encodeURIComponent(normalizedBody)}`);
      }
      return `mailto:${safeTo}${qs.length ? `?${qs.join("&")}` : ""}`;
    }
    case "sms":
      // De-facto SMSTO convention (ZXing/Android) uses the raw message text —
      // percent-encoding makes many readers show literal %20/%0A.
      return `SMSTO:${sanitizePhone(f.sms.number)}:${sanitizeText(f.sms.message)}`;
    case "phone":
      return `tel:${sanitizePhone(f.phone)}`;
    case "gs1":
      return buildGs1DigitalLink(f.gs1);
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

export type Gs1ValidationField =
  | "gs1.domain"
  | "gs1.gtin"
  | "gs1.cpv"
  | "gs1.lot"
  | "gs1.serial"
  | "gs1.expiry";

export type ValidationField =
  | "url"
  | "text"
  | "wifi.ssid"
  | "wifi.password"
  | "vcard.firstName"
  | "vcard.email"
  | "vcard.website"
  | "email.to"
  | "sms.number"
  | "phone"
  | Gs1ValidationField;

/** GS1 General Specifications AI Character Set 82 (alphanumeric + safe punctuation). */
const GS1_CSET82_RE = /^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z ]+$/;

/** Validates all six GS1 Digital Link form fields in fixed priority order and returns per-field errors. */
export function validateGs1Fields(g: Gs1Form): Partial<Record<Gs1ValidationField, string>> {
  const fields: Partial<Record<Gs1ValidationField, string>> = {};
  const domainError = validateGs1Domain(g.domain);
  if (domainError) fields["gs1.domain"] = domainError;
  const gtin = normalizeGtin14(g.gtin);
  if (!gtin.ok) fields["gs1.gtin"] = gtin.reason;
  const cpv = g.cpv.trim();
  if (cpv.length > 20) fields["gs1.cpv"] = "Product variant must be 20 characters or fewer";
  else if (cpv && !GS1_CSET82_RE.test(cpv)) {
    fields["gs1.cpv"] = "Product variant must use standard ASCII GS1 CSET 82 characters";
  }
  const lot = g.lot.trim();
  if (lot.length > 20) fields["gs1.lot"] = "Batch or lot number must be 20 characters or fewer";
  else if (lot && !GS1_CSET82_RE.test(lot)) {
    fields["gs1.lot"] = "Batch or lot number must use standard ASCII GS1 CSET 82 characters";
  }
  const serial = g.serial.trim();
  if (serial.length > 20) fields["gs1.serial"] = "Serial number must be 20 characters or fewer";
  else if (serial && !GS1_CSET82_RE.test(serial)) {
    fields["gs1.serial"] = "Serial number must use standard ASCII GS1 CSET 82 characters";
  }
  if (g.expiry.trim() && !formatGs1Expiry(g.expiry)) {
    fields["gs1.expiry"] = "Enter a valid calendar date as YYYY-MM-DD or YYMMDD (for example, 2027-12-31)";
  }
  return fields;
}

export interface ValidationResult {
  /** Field-level errors keyed by input identifier */
  fields: Partial<Record<ValidationField, string>>;
  /** Form-level errors (e.g., payload exceeds QR EC capacity) */
  form: string[];
  /** Flat list of all blocking error messages */
  errors: string[];
}

function finalizeValidation(
  fields: Partial<Record<ValidationField, string>>,
  form: string[],
): ValidationResult {
  const fieldErrors = Object.values(fields).filter((m): m is string => Boolean(m));
  return { fields, form, errors: [...fieldErrors, ...form] };
}

/** Returns structured field-keyed and form-level blocking problems.
 *  Empty `errors` = payload is encodeable.
 *  Capacity is checked against the SELECTED error-correction level — a
 *  payload that fits at L may not fit at H, and the preview must say so
 *  instead of silently failing to render. */
export function validateFields(
  type: QRType,
  f: FormState,
  ec: ECLevel = "L",
): ValidationResult {
  const fields: Partial<Record<ValidationField, string>> = {};
  const form: string[] = [];

  switch (type) {
    case "url": {
      if (!f.url.trim()) {
        fields.url = "Enter a destination URL";
        return finalizeValidation(fields, form);
      }
      const u = normalizeUrl(f.url);
      if (!u) {
        fields.url = "URLs start with http:// or https://";
        return finalizeValidation(fields, form);
      }
      if (/\s/.test(u) || !isValidHref(u)) {
        fields.url = "That doesn't parse as a valid URL";
        return finalizeValidation(fields, form);
      }
      const bytes = new TextEncoder().encode(u).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `URL exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the URL or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "text": {
      const cleanText = sanitizeText(f.text);
      if (!cleanText.trim()) {
        fields.text = "Type something to encode";
        return finalizeValidation(fields, form);
      }
      const bytes = new TextEncoder().encode(cleanText).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `Text exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the message or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "wifi": {
      const cleanSsid = sanitizeText(f.wifi.ssid).replace(/[\r\n]/g, "");
      if (!cleanSsid.trim()) {
        fields["wifi.ssid"] = "Network name (SSID) is required";
      } else if (new TextEncoder().encode(cleanSsid).length > 32) {
        fields["wifi.ssid"] = "Network name (SSID) must be 32 bytes or fewer";
      }
      if (f.wifi.encryption !== "nopass" && !f.wifi.password) {
        fields["wifi.password"] = "Password required for WPA / WEP";
      }

      const testPayload = buildPayload("wifi", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `WiFi credentials exceed the ${ec} level's maximum capacity. Use shorter SSID/password or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "vcard": {
      if (!f.vcard.firstName.trim() && !f.vcard.lastName.trim()) {
        fields["vcard.firstName"] = "Add at least a first or last name";
      }
      if (f.vcard.email && !EMAIL_RE.test(f.vcard.email.trim())) {
        fields["vcard.email"] = "The contact email looks invalid";
      }
      if (f.vcard.website.trim()) {
        const u = normalizeUrl(f.vcard.website);
        if (!u) {
          fields["vcard.website"] = "Website URLs start with http:// or https://";
          // eslint-disable-next-line no-control-regex -- rejecting control characters in URLs
        } else if (/\s|[\u0000-\u001F\u007F]/.test(u) || !isValidHref(u)) {
          fields["vcard.website"] = "The contact website doesn't parse as a valid URL";
        }
      }

      const testPayload = buildPayload("vcard", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `Contact card exceeds the ${ec} level's maximum capacity. Remove some fields or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "email": {
      if (!f.email.to.trim()) {
        fields["email.to"] = "Recipient address is required";
      } else if (!EMAIL_RE.test(f.email.to.trim())) {
        fields["email.to"] = "Recipient isn't a valid email";
      }

      const testPayload = buildPayload("email", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `Email draft exceeds the ${ec} level's maximum capacity. Shorten subject/body or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "sms": {
      const digits = f.sms.number.replace(/[^\d]/g, "");
      if (digits.length < 3) fields["sms.number"] = "Enter a valid phone number";

      const testPayload = buildPayload("sms", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `Message exceeds the ${ec} level's maximum capacity. Shorten the text or lower the Safety level.`,
        );
      }
      return finalizeValidation(fields, form);
    }
    case "phone": {
      const digits = f.phone.replace(/[^\d]/g, "");
      if (digits.length < 3) fields.phone = "Enter a valid phone number";

      const testPayload = buildPayload("phone", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push("Phone number format exceeds capacity.");
      }
      return finalizeValidation(fields, form);
    }
    case "gs1": {
      const g = f.gs1;
      const gs1Fields = validateGs1Fields(g);
      if (Object.keys(gs1Fields).length > 0) return finalizeValidation(gs1Fields, form);
      const uri = buildGs1DigitalLink(g);
      const bytes = new TextEncoder().encode(uri).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        form.push(
          `Product link exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes).`,
        );
      }
      return finalizeValidation(gs1Fields, form);
    }
  }
}

/** Returns a flat list of blocking problems. Empty = payload is encodeable. */
export function validate(type: QRType, f: FormState, ec: ECLevel = "L"): string[] {
  return validateFields(type, f, ec).errors;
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
