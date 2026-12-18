/* ------------------------------------------------------------------ */
/* QR payload builders — the exact strings encoded into each code      */
/* ------------------------------------------------------------------ */

import type { ECLevel } from "./qr";
import { SITE_URL } from "./site";

export type QRType =
  | "url"
  | "text"
  | "wifi"
  | "vcard"
  | "email"
  | "sms"
  | "phone"
  | "event"
  | "location";

export const QR_TYPE_META: Record<QRType, { label: string; short: string }> = {
  url: { label: "Website link", short: "Link" },
  text: { label: "Short message", short: "Text" },
  wifi: { label: "Wi-Fi network", short: "Wi-Fi" },
  vcard: { label: "Contact card", short: "Card" },
  email: { label: "Email draft", short: "Email" },
  sms: { label: "Text message", short: "Message" },
  phone: { label: "Phone call", short: "Phone" },
  event: { label: "Calendar event", short: "Event" },
  location: { label: "Map location", short: "Location" },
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

export interface EventForm {
  title: string;
  location: string;
  description: string;
  start: string;
  end: string;
  allDay: boolean;
}

export type LocationFormat = "geo" | "maps";

export interface LocationForm {
  lat: string;
  lng: string;
  label: string;
  format: LocationFormat;
}

export interface FormState {
  url: string;
  text: string;
  wifi: WifiForm;
  vcard: VCardForm;
  email: EmailForm;
  sms: SmsForm;
  phone: string;
  event: EventForm;
  location: LocationForm;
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
  event: {
    title: "",
    location: "",
    description: "",
    start: "",
    end: "",
    allDay: false,
  },
  location: {
    lat: "",
    lng: "",
    label: "",
    format: "geo",
  },
};

/**
 * Merges a potentially partial or legacy FormState (e.g. a 7-type build from
 * encrypted device history) with DEFAULT_FORMS so every tab has valid fields.
 */
export function mergeFormsWithDefaults(partial?: Partial<FormState> | null): FormState {
  const src = partial ?? {};
  return {
    ...DEFAULT_FORMS,
    ...src,
    wifi: { ...DEFAULT_FORMS.wifi, ...(src.wifi ?? {}) },
    vcard: { ...DEFAULT_FORMS.vcard, ...(src.vcard ?? {}) },
    email: { ...DEFAULT_FORMS.email, ...(src.email ?? {}) },
    sms: { ...DEFAULT_FORMS.sms, ...(src.sms ?? {}) },
    event: { ...DEFAULT_FORMS.event, ...(src.event ?? {}) },
    location: { ...DEFAULT_FORMS.location, ...(src.location ?? {}) },
  };
}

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

/**
 * RFC 5545 Section 3.3.11 text escaping + control-character sanitization.
 * Escapes backslashes, semicolons, commas, and newlines.
 */
export function icalEscape(v: string): string {
  return sanitizeText(v)
    .replace(/\r\n?/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/;
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

interface ParsedDate {
  y: number;
  m: number;
  d: number;
  ms: number;
}

function parseDateOnly(raw: string): ParsedDate | null {
  const match = DATE_ONLY_RE.exec(raw.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return { y, m, d, ms: dt.getTime() };
}

function parseDateTime(raw: string): { formatted: string; ms: number } | null {
  const match = DATE_TIME_RE.exec(raw.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const hh = Number(match[4]);
  const mm = Number(match[5]);
  const ss = match[6] ? Number(match[6]) : 0;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  const dt = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d ||
    dt.getUTCHours() !== hh ||
    dt.getUTCMinutes() !== mm
  ) {
    return null;
  }
  return {
    formatted: `${String(y).padStart(4, "0")}${pad2(m)}${pad2(d)}T${pad2(hh)}${pad2(mm)}${pad2(ss)}`,
    ms: dt.getTime(),
  };
}

function formatIcalDate(dt: Date): string {
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}${pad2(dt.getUTCMonth() + 1)}${pad2(
    dt.getUTCDate(),
  )}`;
}

const COORD_NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

function parseCoord(raw: string): number | null {
  const trimmed = raw.trim();
  if (!COORD_NUM_RE.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function isValidLatLng(lat: number, lng: number): boolean {
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

function formatCoordString(n: number): string {
  // Trim trailing precision noise while preserving up to 6 decimal places (~0.1m)
  return String(Number(n.toFixed(6)));
}

/**
 * Offline parser for pasted coordinates or standard map URLs.
 * Supports:
 * - Plain "lat, lng" or "lat lng"
 * - geo:lat,lng[?q=lat,lng(label)]
 * - Google Maps (@lat,lng, !3dlat!4dlng, ?q=lat,lng, ?query=lat,lng, ?ll=lat,lng)
 * - Apple Maps (?ll=lat,lng, ?sll=lat,lng)
 * - OpenStreetMap (#map=zoom/lat/lng, ?mlat=...&mlon=...)
 * Performs zero network requests.
 */
export function parseLocationInput(
  raw: string,
): { lat: string; lng: string; label?: string } | null {
  const input = sanitizeText(raw).trim();
  if (!input) return null;

  const makeResult = (latStr: string, lngStr: string, label?: string) => {
    const lat = parseCoord(latStr);
    const lng = parseCoord(lngStr);
    if (lat === null || lng === null || !isValidLatLng(lat, lng)) return null;
    const cleanLabel = label ? sanitizeText(label).replace(/[\r\n]/g, " ").trim() : "";
    return cleanLabel
      ? { lat: formatCoordString(lat), lng: formatCoordString(lng), label: cleanLabel }
      : { lat: formatCoordString(lat), lng: formatCoordString(lng) };
  };

  // 1. Plain "lat, lng" or "lat lng"
  const plainMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*[,\s]\s*([+-]?(?:\d+\.?\d*|\.\d+))$/.exec(
    input,
  );
  if (plainMatch) {
    return makeResult(plainMatch[1], plainMatch[2]);
  }

  // 2. geo: URI
  if (/^geo:/i.test(input)) {
    const geoMatch =
      /^geo:([+-]?(?:\d+\.?\d*|\.\d+)),([+-]?(?:\d+\.?\d*|\.\d+))(?:,[^?]*)?(?:\?(.*))?$/i.exec(
        input,
      );
    if (!geoMatch) return null;
    let label: string | undefined;
    if (geoMatch[3]) {
      const params = new URLSearchParams(geoMatch[3]);
      const q = params.get("q");
      if (q) {
        const labelMatch = /\(([^)]+)\)\s*$/.exec(q);
        if (labelMatch) label = labelMatch[1];
      }
    }
    return makeResult(geoMatch[1], geoMatch[2], label);
  }

  // 3. HTTP(S) map URLs
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  // Google Maps exact pin data (!3d<lat>!4d<lng>) — check before @ viewport center
  const pinMatch = /!3d([+-]?\d+(?:\.\d+)?)!4d([+-]?\d+(?:\.\d+)?)/.exec(url.href);
  if (pinMatch) {
    const placeMatch = /\/maps\/place\/([^/]+)/.exec(url.pathname);
    let label: string | undefined;
    if (placeMatch) {
      try {
        label = decodeURIComponent(placeMatch[1].replace(/\+/g, " "));
      } catch {
        label = undefined;
      }
    }
    return makeResult(pinMatch[1], pinMatch[2], label);
  }

  // OpenStreetMap ?mlat=...&mlon=...
  const mlat = url.searchParams.get("mlat");
  const mlon = url.searchParams.get("mlon");
  if (mlat && mlon) {
    return makeResult(mlat, mlon);
  }

  // OpenStreetMap #map=zoom/lat/lng
  const osmHash = /map=\d+(?:\.\d+)?\/([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)/.exec(url.hash);
  if (osmHash) {
    return makeResult(osmHash[1], osmHash[2]);
  }

  // Query params: q, query, ll, sll, center
  for (const key of ["ll", "sll", "q", "query", "center"]) {
    const val = url.searchParams.get(key);
    if (!val) continue;
    const coordMatch =
      /^([+-]?(?:\d+\.?\d*|\.\d+))\s*,\s*([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*\(([^)]+)\))?$/.exec(
        val.trim(),
      );
    if (coordMatch) {
      const fallbackLabel =
        key === "ll" || key === "sll" ? url.searchParams.get("q") ?? undefined : undefined;
      return makeResult(coordMatch[1], coordMatch[2], coordMatch[3] || fallbackLabel);
    }
  }

  // Google Maps @lat,lng[,zoom]
  const atMatch = /@([+-]?\d+(?:\.\d+)?),([+-]?\d+(?:\.\d+)?)/.exec(url.pathname + url.hash);
  if (atMatch) {
    return makeResult(atMatch[1], atMatch[2]);
  }

  return null;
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
      return `SMSTO:${f.sms.number.replace(/[^\d+]/g, "")}:${f.sms.message}`;
    case "phone":
      return `tel:${f.phone.replace(/[^\d+]/g, "")}`;
    case "event": {
      const ev = f.event;
      const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//StitchCode//QR Studio//EN", "BEGIN:VEVENT"];
      if (ev.title.trim()) lines.push(`SUMMARY:${icalEscape(ev.title.trim())}`);
      if (ev.allDay) {
        const start = parseDateOnly(ev.start);
        if (start) {
          lines.push(`DTSTART;VALUE=DATE:${formatIcalDate(new Date(start.ms))}`);
          const end = ev.end.trim() ? parseDateOnly(ev.end) : start;
          if (end) {
            // RFC 5545 VALUE=DATE DTEND is non-inclusive (the day after the final day)
            const exclusiveEnd = new Date(Date.UTC(end.y, end.m - 1, end.d + 1));
            lines.push(`DTEND;VALUE=DATE:${formatIcalDate(exclusiveEnd)}`);
          }
        }
      } else {
        const start = parseDateTime(ev.start);
        if (start) lines.push(`DTSTART:${start.formatted}`);
        if (ev.end.trim()) {
          const end = parseDateTime(ev.end);
          if (end) lines.push(`DTEND:${end.formatted}`);
        }
      }
      if (ev.location.trim()) lines.push(`LOCATION:${icalEscape(ev.location.trim())}`);
      if (ev.description.trim()) lines.push(`DESCRIPTION:${icalEscape(ev.description.trim())}`);
      lines.push("END:VEVENT", "END:VCALENDAR");
      return lines.join("\n");
    }
    case "location": {
      const loc = f.location;
      const lat = parseCoord(loc.lat);
      const lng = parseCoord(loc.lng);
      if (lat === null || lng === null || !isValidLatLng(lat, lng)) return "";
      const latStr = formatCoordString(lat);
      const lngStr = formatCoordString(lng);
      const safeLabel = sanitizeText(loc.label).replace(/[\r\n]/g, " ").trim();
      if (loc.format === "maps") {
        return safeLabel
          ? `https://maps.google.com/?q=${latStr},${lngStr}(${encodeURIComponent(safeLabel)})`
          : `https://maps.google.com/?q=${latStr},${lngStr}`;
      }
      return safeLabel
        ? `geo:${latStr},${lngStr}?q=${latStr},${lngStr}(${encodeURIComponent(safeLabel)})`
        : `geo:${latStr},${lngStr}`;
    }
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
      if (f.vcard.website.trim()) {
        const u = normalizeUrl(f.vcard.website);
        if (!u) return ["Website URLs start with http:// or https://"];
        // eslint-disable-next-line no-control-regex -- rejecting control characters in URLs
        if (/\s|[\u0000-\u001F\u007F]/.test(u) || !isValidHref(u)) {
          return ["The contact website doesn't parse as a valid URL"];
        }
      }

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
    case "event": {
      const issues: string[] = [];
      const ev = f.event;
      if (!ev.title.trim()) issues.push("Event title is required");

      if (ev.allDay) {
        const start = ev.start.trim() ? parseDateOnly(ev.start) : null;
        if (!ev.start.trim()) {
          issues.push("Event start date is required");
        } else if (!start) {
          issues.push("Event start date is invalid");
        }
        if (ev.end.trim()) {
          const end = parseDateOnly(ev.end);
          if (!end) {
            issues.push("Event end date is invalid");
          } else if (start && end.ms < start.ms) {
            issues.push("Event end date must be on or after the start date");
          }
        }
      } else {
        const start = ev.start.trim() ? parseDateTime(ev.start) : null;
        if (!ev.start.trim()) {
          issues.push("Event start time is required");
        } else if (!start) {
          issues.push("Event start time is invalid");
        }
        if (ev.end.trim()) {
          const end = parseDateTime(ev.end);
          if (!end) {
            issues.push("Event end time is invalid");
          } else if (start && end.ms < start.ms) {
            issues.push("Event end time must be after the start time");
          }
        }
      }

      const testPayload = buildPayload("event", f);
      const bytes = new TextEncoder().encode(testPayload).length;
      if (bytes > MAX_PAYLOAD_BYTES[ec]) {
        issues.push(
          `Event details exceed the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the notes or lower the Safety level.`,
        );
      }
      return issues;
    }
    case "location": {
      const issues: string[] = [];
      const loc = f.location;
      const lat = parseCoord(loc.lat);
      const lng = parseCoord(loc.lng);

      if (!loc.lat.trim()) {
        issues.push("Latitude is required");
      } else if (lat === null || lat < -90 || lat > 90) {
        issues.push("Latitude must be between -90 and 90");
      }

      if (!loc.lng.trim()) {
        issues.push("Longitude is required");
      } else if (lng === null || lng < -180 || lng > 180) {
        issues.push("Longitude must be between -180 and 180");
      }

      if (issues.length === 0) {
        const testPayload = buildPayload("location", f);
        const bytes = new TextEncoder().encode(testPayload).length;
        if (bytes > MAX_PAYLOAD_BYTES[ec]) {
          issues.push(
            `Location exceeds the ${ec} level's maximum capacity (${MAX_PAYLOAD_BYTES[ec]} bytes). Shorten the label or lower the Safety level.`,
          );
        }
      }
      return issues;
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
    case "event":
      return f.event.title.trim() || "—";
    case "location": {
      const label = f.location.label.trim();
      const lat = f.location.lat.trim();
      const lng = f.location.lng.trim();
      const coords = lat && lng ? `${lat}, ${lng}` : "";
      if (label && coords) return `${label} (${coords})`;
      return label || coords || "—";
    }
  }
}
