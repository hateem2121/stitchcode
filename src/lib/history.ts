import type { QRType, FormState } from "./payloads";
import { DEFAULT_STYLE, type StyleState } from "./style";
import { vaultGet, vaultSet } from "./crypto";

export interface HistoryItem {
  id: string;
  ts: number;
  type: QRType;
  forms: FormState;
  style: StyleState;
  payload: string;
}

export const HISTORY_VAULT_KEY = "history";
/** Kept small on purpose: history stores full style (including deduplicated
 *  logo data URLs) inside the encrypted vault. */
export const HISTORY_MAX = 8;

export interface StoredHistoryStyle extends Omit<StyleState, "logo"> {
  logo?: string | null;
  logoRef?: string | null;
}

export interface StoredHistoryItem extends Omit<HistoryItem, "style"> {
  style: StoredHistoryStyle;
}

export interface HistoryEnvelopeV2 {
  v: 2;
  logos: Record<string, string>;
  items: StoredHistoryItem[];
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

function isValidStoredItem(x: unknown): x is StoredHistoryItem {
  return (
    !!x &&
    typeof x === "object" &&
    typeof (x as { id?: unknown }).id === "string" &&
    typeof (x as { ts?: unknown }).ts === "number" &&
    typeof (x as { type?: unknown }).type === "string" &&
    typeof (x as { payload?: unknown }).payload === "string" &&
    !!(x as { style?: unknown }).style &&
    typeof (x as { style?: unknown }).style === "object" &&
    !!(x as { forms?: unknown }).forms &&
    typeof (x as { forms?: unknown }).forms === "object"
  );
}

/**
 * Pack history items into a v2 persistence envelope where each unique
 * `style.logo` data URL is stored once in `logos` keyed by its SHA-256 hex
 * digest and referenced by `style.logoRef`.
 */
export async function packHistory(items: HistoryItem[]): Promise<HistoryEnvelopeV2> {
  const logos: Record<string, string> = {};
  const seen = new Map<string, string>();
  const storedItems: StoredHistoryItem[] = [];

  for (const item of items) {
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
 * Unpack either a v2 deduplicated history envelope or a legacy `HistoryItem[]`
 * array into in-memory `HistoryItem[]` records.
 */
export function unpackHistory(stored: unknown): HistoryItem[] {
  if (Array.isArray(stored)) {
    return stored
      .filter((x): x is HistoryItem => isValidStoredItem(x))
      .map((x) => ({
        ...x,
        style: {
          ...DEFAULT_STYLE,
          ...x.style,
          transparentBg: Boolean(x.style.transparentBg),
        },
      }));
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
    const out: HistoryItem[] = [];

    for (const rawItem of (stored as { items: unknown[] }).items) {
      if (!isValidStoredItem(rawItem)) continue;
      const { logoRef, logo, ...restStyle } = rawItem.style;
      let rehydratedLogo: string | null = null;
      if (typeof logoRef === "string") {
        const found = Object.prototype.hasOwnProperty.call(logos, logoRef)
          ? logos[logoRef]
          : undefined;
        rehydratedLogo = typeof found === "string" ? found : null;
      } else if (typeof logo === "string") {
        rehydratedLogo = logo;
      }
      out.push({
        ...rawItem,
        style: {
          ...DEFAULT_STYLE,
          ...restStyle,
          transparentBg: Boolean(restStyle.transparentBg),
          logo: rehydratedLogo,
        } as StyleState,
      });
    }
    return out;
  }

  return [];
}

/**
 * Loads history from the encrypted vault (IndexedDB). Legacy localStorage
 * formats are adopted by openVault()'s migration pass before this runs.
 */
export async function loadHistory(): Promise<HistoryItem[]> {
  try {
    const stored = await vaultGet<unknown>(HISTORY_VAULT_KEY);
    return unpackHistory(stored);
  } catch {
    return [];
  }
}

/**
 * Packs and persists history into the encrypted vault (IndexedDB).
 */
export async function saveHistory(items: HistoryItem[]): Promise<void> {
  const envelope = await packHistory(items);
  await vaultSet(HISTORY_VAULT_KEY, envelope);
}
