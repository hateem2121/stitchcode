import { DEFAULT_STYLE, type StyleState } from "./style";
import { vaultGet, vaultSet } from "./crypto";

export interface BrandTemplate {
  id: string;
  name: string;
  ts: number;
  style: StyleState;
}

export const TEMPLATES_VAULT_KEY = "brand-templates";
export const TEMPLATES_MAX = 30;
export const TEMPLATE_NAME_MAX = 40;

interface StoredTemplateStyle extends Omit<StyleState, "logo"> {
  logo?: string | null;
  logoRef?: string | null;
}

interface StoredBrandTemplate extends Omit<BrandTemplate, "style"> {
  style: StoredTemplateStyle;
}

export interface TemplatesEnvelopeV2 {
  v: 2;
  logos: Record<string, string>;
  items: StoredBrandTemplate[];
}

export function newTemplateId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeTemplateName(name: string): string {
  return name.trim().slice(0, TEMPLATE_NAME_MAX);
}

const STYLE_KEYS = Object.keys(DEFAULT_STYLE) as Array<keyof StyleState>;

export function styleMatchesTemplate(current: StyleState, templateStyle: StyleState): boolean {
  return STYLE_KEYS.every((k) => current[k] === templateStyle[k]);
}

async function hashLogo(logo: string): Promise<string> {
  const bytes = new TextEncoder().encode(logo);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer),
  );
  let hex = "";
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function isValidStoredTemplate(x: unknown): x is StoredBrandTemplate {
  return (
    !!x &&
    typeof x === "object" &&
    typeof (x as { id?: unknown }).id === "string" &&
    typeof (x as { name?: unknown }).name === "string" &&
    typeof (x as { ts?: unknown }).ts === "number" &&
    !!(x as { style?: unknown }).style &&
    typeof (x as { style?: unknown }).style === "object"
  );
}

function hydrateStyle(rawStyle: StoredTemplateStyle, logos: Record<string, unknown>): StyleState {
  const { logoRef, logo, ...restStyle } = rawStyle;
  let rehydratedLogo: string | null = null;
  if (typeof logoRef === "string") {
    const found = Object.prototype.hasOwnProperty.call(logos, logoRef) ? logos[logoRef] : undefined;
    rehydratedLogo = typeof found === "string" ? found : null;
  } else if (typeof logo === "string") {
    rehydratedLogo = logo;
  }
  return {
    ...DEFAULT_STYLE,
    ...restStyle,
    logo: rehydratedLogo,
  };
}

/**
 * Pack brand templates into a v2 persistence envelope where each unique
 * `style.logo` data URL is stored once in `logos` keyed by its SHA-256 hex
 * digest and referenced by `style.logoRef`.
 */
export async function packTemplates(items: BrandTemplate[]): Promise<TemplatesEnvelopeV2> {
  const logos: Record<string, string> = {};
  const seen = new Map<string, string>();
  const storedItems: StoredBrandTemplate[] = [];

  for (const item of items.slice(0, TEMPLATES_MAX)) {
    const { logo, ...restStyle } = item.style;
    if (logo) {
      let ref = seen.get(logo);
      if (!ref) {
        ref = await hashLogo(logo);
        seen.set(logo, ref);
        logos[ref] = logo;
      }
      storedItems.push({ ...item, style: { ...restStyle, logoRef: ref } });
    } else {
      storedItems.push({ ...item, style: { ...restStyle, logoRef: null } });
    }
  }

  return { v: 2, logos, items: storedItems };
}

/**
 * Unpack a v2 deduplicated templates envelope (or plain array fallback)
 * into in-memory `BrandTemplate[]` records merged onto `DEFAULT_STYLE`.
 */
export function unpackTemplates(stored: unknown): BrandTemplate[] {
  if (Array.isArray(stored)) {
    const out: BrandTemplate[] = [];
    for (const rawItem of stored) {
      if (!isValidStoredTemplate(rawItem)) continue;
      const name = normalizeTemplateName(rawItem.name);
      if (!name) continue;
      out.push({
        id: rawItem.id,
        name,
        ts: rawItem.ts,
        style: hydrateStyle(rawItem.style, {}),
      });
    }
    return out.slice(0, TEMPLATES_MAX);
  }

  if (
    stored &&
    typeof stored === "object" &&
    (stored as { v?: unknown }).v === 2 &&
    Array.isArray((stored as { items?: unknown }).items)
  ) {
    const rawLogos = (stored as { logos?: unknown }).logos;
    const logos: Record<string, unknown> =
      rawLogos && typeof rawLogos === "object" ? (rawLogos as Record<string, unknown>) : {};
    const out: BrandTemplate[] = [];

    for (const rawItem of (stored as { items: unknown[] }).items) {
      if (!isValidStoredTemplate(rawItem)) continue;
      const name = normalizeTemplateName(rawItem.name);
      if (!name) continue;
      out.push({
        id: rawItem.id,
        name,
        ts: rawItem.ts,
        style: hydrateStyle(rawItem.style, logos),
      });
    }
    return out.slice(0, TEMPLATES_MAX);
  }

  return [];
}

/**
 * Loads saved brand templates from the encrypted vault (IndexedDB).
 */
export async function loadTemplates(): Promise<BrandTemplate[]> {
  try {
    const stored = await vaultGet<unknown>(TEMPLATES_VAULT_KEY);
    return unpackTemplates(stored);
  } catch {
    return [];
  }
}

/**
 * Packs and persists brand templates into the encrypted vault (IndexedDB).
 */
export async function saveTemplates(items: BrandTemplate[]): Promise<void> {
  const envelope = await packTemplates(items);
  await vaultSet(TEMPLATES_VAULT_KEY, envelope);
}
