import { DEFAULT_FORMS, type FormState, type QRType } from "./payloads";
import { DEFAULT_STYLE, type StyleState } from "./style";
import type { SubstrateId } from "./useScanVerification";

const DRAFT_KEY = "stitchcode:draft:v1";
const MAX_LOGO_SESSION_CHARS = 512_000;

export interface SessionDraft {
  type: QRType;
  forms: FormState;
  style: StyleState;
  substrate: SubstrateId;
  batchRawText: string;
}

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

const VALID_SUBSTRATES = new Set<SubstrateId>([
  "white",
  "kraft",
  "knit",
  "cotton",
  "nylon",
]);

function isSafeString(v: unknown): v is string {
  return typeof v === "string";
}

function hydrateForms(raw: unknown): FormState {
  if (!raw || typeof raw !== "object") return DEFAULT_FORMS;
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
    url: isSafeString(f.url) ? f.url : DEFAULT_FORMS.url,
    text: isSafeString(f.text) ? f.text : DEFAULT_FORMS.text,
    wifi: {
      ssid: isSafeString(wifi.ssid) ? wifi.ssid : "",
      password: isSafeString(wifi.password) ? wifi.password : "",
      encryption,
      hidden: Boolean(wifi.hidden),
    },
    vcard: {
      firstName: isSafeString(vcard.firstName) ? vcard.firstName : "",
      lastName: isSafeString(vcard.lastName) ? vcard.lastName : "",
      org: isSafeString(vcard.org) ? vcard.org : "",
      title: isSafeString(vcard.title) ? vcard.title : "",
      phone: isSafeString(vcard.phone) ? vcard.phone : "",
      email: isSafeString(vcard.email) ? vcard.email : "",
      website: isSafeString(vcard.website) ? vcard.website : "",
    },
    email: {
      to: isSafeString(email.to) ? email.to : "",
      subject: isSafeString(email.subject) ? email.subject : "",
      body: isSafeString(email.body) ? email.body : "",
    },
    sms: {
      number: isSafeString(sms.number) ? sms.number : "",
      message: isSafeString(sms.message) ? sms.message : "",
    },
    phone: isSafeString(f.phone) ? f.phone : "",
    gs1: {
      domain: isSafeString(gs1.domain) ? gs1.domain : DEFAULT_FORMS.gs1.domain,
      gtin: isSafeString(gs1.gtin) ? gs1.gtin : "",
      cpv: isSafeString(gs1.cpv) ? gs1.cpv : "",
      lot: isSafeString(gs1.lot) ? gs1.lot : "",
      serial: isSafeString(gs1.serial) ? gs1.serial : "",
      expiry: isSafeString(gs1.expiry) ? gs1.expiry : "",
    },
  };
}

export function loadDraftSession(): SessionDraft | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const type = VALID_TYPES.has(parsed.type as QRType) ? (parsed.type as QRType) : "url";
    const substrate = VALID_SUBSTRATES.has(parsed.substrate as SubstrateId)
      ? (parsed.substrate as SubstrateId)
      : "white";
    const rawStyle =
      parsed.style && typeof parsed.style === "object"
        ? (parsed.style as Partial<StyleState>)
        : {};
    const style: StyleState = {
      ...DEFAULT_STYLE,
      ...rawStyle,
      logo:
        typeof rawStyle.logo === "string" && rawStyle.logo.startsWith("data:image/")
          ? rawStyle.logo
          : null,
    };
    return {
      type,
      forms: hydrateForms(parsed.forms),
      style,
      substrate,
      batchRawText: isSafeString(parsed.batchRawText) ? parsed.batchRawText : "",
    };
  } catch {
    return null;
  }
}

export function saveDraftSession(draft: SessionDraft): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    const compactStyle: StyleState =
      draft.style.logo && draft.style.logo.length > MAX_LOGO_SESSION_CHARS
        ? { ...draft.style, logo: null }
        : draft.style;
    const serialized = JSON.stringify({ ...draft, style: compactStyle });
    window.sessionStorage.setItem(DRAFT_KEY, serialized);
  } catch {
    /* quota or private-mode sessionStorage block — try once without logo */
    try {
      const noLogo = JSON.stringify({
        ...draft,
        style: { ...draft.style, logo: null },
      });
      window.sessionStorage.setItem(DRAFT_KEY, noLogo);
    } catch {
      /* ignore */
    }
  }
}

export function clearDraftSession(): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
