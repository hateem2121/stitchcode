import {
  DEFAULT_FORMS,
  hasDangerousUriScheme,
  sanitizeText,
  type FormState,
  type QRType,
} from "./payloads";
import {
  clampExportPx,
  clampPrintWidthMm,
  DEFAULT_STYLE,
  type StyleState,
} from "./style";
import { HISTORY_LABEL_MAX_LENGTH, type HistoryItem } from "./history";
import { normalizeHexColor, type CornerStyle, type DotStyle, type ECLevel, type FrameStyle, type LogoEdge } from "./qr";
import { sanitizeSvg } from "./sanitizeSvg";

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMPORT_ITEMS = 40;
const MAX_PAYLOAD_LENGTH = 4096;
const MAX_LOGO_LENGTH = 2 * 1024 * 1024;

const VALID_TYPES = new Set<QRType>([
  "url",
  "text",
  "wifi",
  "vcard",
  "email",
  "sms",
  "phone",
  "gs1",
]);
const VALID_EC = new Set<ECLevel>(["L", "M", "Q", "H"]);
const VALID_DOT = new Set<DotStyle>(["square", "rounded", "dots"]);
const VALID_CORNER = new Set<CornerStyle>(["square", "rounded"]);
const VALID_LOGO_MODE = new Set<"stitch" | "inlay">(["stitch", "inlay"]);
const VALID_LOGO_EDGE = new Set<LogoEdge>(["dither", "ordered", "crisp"]);
const VALID_FRAME = new Set<FrameStyle>(["none", "bottom", "top", "box"]);

export type HistoryImportResult =
  | { ok: true; items: HistoryItem[]; skipped: number }
  | { ok: false; error: string; encrypted?: boolean };

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

function safeStr(v: unknown, maxLen = 2000, fallback = ""): string {
  if (typeof v !== "string") return fallback;
  return sanitizeText(v).slice(0, maxLen);
}

function sanitizeImportedLogo(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  if (raw.length > MAX_LOGO_LENGTH) return null;
  const trimmed = raw.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    try {
      const comma = trimmed.indexOf(",");
      if (comma === -1) return null;
      const meta = trimmed.slice(0, comma);
      const body = trimmed.slice(comma + 1);
      const rawSvg = /;base64/i.test(meta)
        ? new TextDecoder().decode(
            Uint8Array.from(atob(body.replace(/\s+/g, "")), (ch) => ch.charCodeAt(0)),
          )
        : decodeURIComponent(body);
      const cleanSvg = sanitizeSvg(rawSvg);
      if (!cleanSvg || !cleanSvg.includes("<svg")) return null;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`;
    } catch {
      return null;
    }
  }
  return null;
}

function sanitizeForms(raw: unknown): FormState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const f = raw as Record<string, unknown>;
  const wifi = (f.wifi && typeof f.wifi === "object" ? f.wifi : {}) as Record<string, unknown>;
  const vcard = (f.vcard && typeof f.vcard === "object" ? f.vcard : {}) as Record<string, unknown>;
  const email = (f.email && typeof f.email === "object" ? f.email : {}) as Record<string, unknown>;
  const sms = (f.sms && typeof f.sms === "object" ? f.sms : {}) as Record<string, unknown>;
  const gs1 = (f.gs1 && typeof f.gs1 === "object" ? f.gs1 : {}) as Record<string, unknown>;

  const enc = wifi.encryption;
  const encryption =
    enc === "WPA" || enc === "SAE" || enc === "WEP" || enc === "nopass"
      ? enc
      : DEFAULT_FORMS.wifi.encryption;

  return {
    url: safeStr(f.url, 4096, ""),
    text: safeStr(f.text, 4096, ""),
    wifi: {
      ssid: safeStr(wifi.ssid, 256),
      password: encryption === "nopass" ? "" : safeStr(wifi.password, 256),
      encryption,
      hidden: Boolean(wifi.hidden),
    },
    vcard: {
      firstName: safeStr(vcard.firstName, 200),
      lastName: safeStr(vcard.lastName, 200),
      org: safeStr(vcard.org, 200),
      title: safeStr(vcard.title, 200),
      phone: safeStr(vcard.phone, 64),
      email: safeStr(vcard.email, 256),
      website: safeStr(vcard.website, 1024),
    },
    email: {
      to: safeStr(email.to, 256),
      subject: safeStr(email.subject, 512),
      body: safeStr(email.body, 2048),
    },
    sms: {
      number: safeStr(sms.number, 64),
      message: safeStr(sms.message, 1024),
    },
    phone: safeStr(f.phone, 64),
    gs1: {
      domain: safeStr(gs1.domain, 256, DEFAULT_FORMS.gs1.domain),
      gtin: safeStr(gs1.gtin, 32),
      cpv: safeStr(gs1.cpv, 32),
      lot: safeStr(gs1.lot, 32),
      serial: safeStr(gs1.serial, 32),
      expiry: safeStr(gs1.expiry, 16),
    },
  };
}

function sanitizeStyle(raw: unknown): StyleState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  const fg = typeof s.fg === "string" ? normalizeHexColor(s.fg) ?? DEFAULT_STYLE.fg : DEFAULT_STYLE.fg;
  const bg = typeof s.bg === "string" ? normalizeHexColor(s.bg) ?? DEFAULT_STYLE.bg : DEFAULT_STYLE.bg;
  const frameColor =
    typeof s.frameColor === "string" ? normalizeHexColor(s.frameColor) : null;
  const frameTextColor =
    typeof s.frameTextColor === "string" ? normalizeHexColor(s.frameTextColor) : null;

  return {
    ec: VALID_EC.has(s.ec as ECLevel) ? (s.ec as ECLevel) : DEFAULT_STYLE.ec,
    margin: Math.round(clampNum(s.margin, 0, 10, DEFAULT_STYLE.margin)),
    fg,
    bg,
    transparentBg: Boolean(s.transparentBg),
    dotStyle: VALID_DOT.has(s.dotStyle as DotStyle) ? (s.dotStyle as DotStyle) : DEFAULT_STYLE.dotStyle,
    cornerStyle: VALID_CORNER.has(s.cornerStyle as CornerStyle)
      ? (s.cornerStyle as CornerStyle)
      : DEFAULT_STYLE.cornerStyle,
    logo: sanitizeImportedLogo(s.logo),
    logoMode: VALID_LOGO_MODE.has(s.logoMode as "stitch" | "inlay")
      ? (s.logoMode as "stitch" | "inlay")
      : DEFAULT_STYLE.logoMode,
    logoScale: clampNum(s.logoScale, 0.1, 1.0, DEFAULT_STYLE.logoScale),
    logoThreshold: clampNum(s.logoThreshold, 0.15, 0.85, DEFAULT_STYLE.logoThreshold),
    logoBrightness: clampNum(s.logoBrightness, 0.4, 2.6, DEFAULT_STYLE.logoBrightness),
    logoContrast: clampNum(s.logoContrast, 0.5, 2.6, DEFAULT_STYLE.logoContrast),
    logoFade: clampNum(s.logoFade, 0, 0.6, DEFAULT_STYLE.logoFade),
    logoEdge: VALID_LOGO_EDGE.has(s.logoEdge as LogoEdge)
      ? (s.logoEdge as LogoEdge)
      : DEFAULT_STYLE.logoEdge,
    frameStyle: VALID_FRAME.has(s.frameStyle as FrameStyle)
      ? (s.frameStyle as FrameStyle)
      : DEFAULT_STYLE.frameStyle,
    frameText: safeStr(s.frameText, 32, DEFAULT_STYLE.frameText),
    frameColor,
    frameTextColor,
    dotGain: clampNum(s.dotGain, 0, 0.12, DEFAULT_STYLE.dotGain),
    pdfWidthMm: clampPrintWidthMm(
      typeof s.pdfWidthMm === "number" ? s.pdfWidthMm : DEFAULT_STYLE.pdfWidthMm,
    ),
    pdfCropMarks: typeof s.pdfCropMarks === "boolean" ? s.pdfCropMarks : DEFAULT_STYLE.pdfCropMarks,
    pdfColorSpace: s.pdfColorSpace === "cmyk" ? "cmyk" : "rgb",
    exportPx: clampExportPx(
      typeof s.exportPx === "number" ? s.exportPx : DEFAULT_STYLE.exportPx,
    ),
  };
}

/**
 * Strictly validates and sanitizes a StitchCode JSON backup file.
 * Never throws and never lets malformed records reach React render paths.
 */
export function parseHistoryBackup(rawText: string): HistoryImportResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: "That backup file is empty." };
  }
  if (rawText.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: "Backup file is too large — keep it under 10 MB." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "Couldn't read that file — it isn't a valid JSON backup." };
  }

  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    (parsed as { encrypted?: unknown }).encrypted === true &&
    typeof (parsed as { salt?: unknown }).salt === "string" &&
    typeof (parsed as { ct?: unknown }).ct === "string"
  ) {
    return {
      ok: false,
      encrypted: true,
      error: "This backup is passphrase-encrypted — enter its passphrase to unlock and import.",
    };
  }

  const rawList: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;

  if (!rawList) {
    return { ok: false, error: "That JSON file doesn't look like a StitchCode builds backup." };
  }

  const items: HistoryItem[] = [];
  let skipped = 0;

  for (const entry of rawList) {
    if (items.length >= MAX_IMPORT_ITEMS) {
      skipped++;
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      skipped++;
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim().slice(0, 128) : "";
    const type = rec.type as QRType;
    const payload = typeof rec.payload === "string" ? sanitizeText(rec.payload).trim() : "";
    if (!id || !VALID_TYPES.has(type) || !payload || payload.length > MAX_PAYLOAD_LENGTH || hasDangerousUriScheme(payload)) {
      skipped++;
      continue;
    }
    const forms = sanitizeForms(rec.forms);
    const style = sanitizeStyle(rec.style);
    if (!forms || !style) {
      skipped++;
      continue;
    }
    const ts =
      typeof rec.ts === "number" && Number.isFinite(rec.ts) && rec.ts > 0
        ? rec.ts
        : Date.now();

    const item: HistoryItem = {
      id,
      ts,
      type,
      forms,
      style,
      payload,
    };
    if (typeof rec.label === "string") {
      const cleanLabel = sanitizeText(rec.label).trim().slice(0, HISTORY_LABEL_MAX_LENGTH);
      if (cleanLabel) item.label = cleanLabel;
    }
    if (rec.pinned === true) {
      item.pinned = true;
    }
    items.push(item);
  }

  if (items.length === 0) {
    return {
      ok: false,
      error: "No valid saved QR builds were found inside that backup file.",
    };
  }

  return { ok: true, items, skipped };
}
