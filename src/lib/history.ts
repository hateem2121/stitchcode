import { summarize, type QRType, type FormState } from "./payloads";
import type { StyleState } from "./style";
import { vaultGet, vaultSet } from "./crypto";

export interface HistoryItem {
  id: string;
  ts: number;
  type: QRType;
  forms: FormState;
  style: StyleState;
  payload: string;
  label?: string;
  pinned?: boolean;
}

export const HISTORY_VAULT_KEY = "history";
/** Total history cap stored in the encrypted IndexedDB vault (logos are
 *  deduplicated by SHA-256). Pinned builds are exempt from autosave slicing
 *  up to PINNED_MAX. */
export const HISTORY_MAX = 30;
export const PINNED_MAX = 20;
export const HISTORY_AUTOSAVE_DEBOUNCE_MS = 1500;
export const HISTORY_LABEL_MAX_LENGTH = 80;

/** Identity of a build for autosave dedupe — includes a logo fingerprint
 *  (length + head/tail) so swapping the picture with identical settings still
 *  saves, without stringifying a multi-megabyte data URL on every keystroke. */
export function historySignature(item: Pick<HistoryItem, "payload" | "style">): string {
  const { logo, ...rest } = item.style;
  let logoSig = "";
  if (logo) {
    const mid = Math.floor(logo.length / 2);
    logoSig = `${logo.length}:${logo.slice(0, 64)}:${logo.slice(Math.max(0, mid - 16), mid + 16)}:${logo.slice(-32)}`;
  }
  return JSON.stringify({ p: item.payload, s: rest, logo: logoSig });
}

/** Visible display label for a history card: custom label if set, otherwise
 *  the one-line human summary from `summarize()`. */
export function getHistoryLabel(item: Pick<HistoryItem, "type" | "forms" | "label" | "payload">): string {
  const custom = item.label?.trim();
  if (custom) return custom;
  try {
    return summarize(item.type, item.forms) || item.payload || "—";
  } catch {
    return item.payload || "—";
  }
}

/** Human-readable type badge text for history cards and screen-reader labels. */
export function formatHistoryType(type: QRType): string {
  return type === "wifi" ? "WI-FI" : type.toUpperCase();
}

function partitionByPinned(items: HistoryItem[]): {
  pinned: HistoryItem[];
  unpinned: HistoryItem[];
} {
  const pinned: HistoryItem[] = [];
  const unpinned: HistoryItem[] = [];
  for (const item of items) {
    if (item.pinned) {
      pinned.push(item);
    } else {
      unpinned.push(item);
    }
  }
  return { pinned, unpinned };
}

/** Sort pinned builds ahead of unpinned builds, newest-first within each group. */
export function sortHistory(items: HistoryItem[]): HistoryItem[] {
  const { pinned, unpinned } = partitionByPinned(items);
  pinned.sort((a, b) => b.ts - a.ts);
  unpinned.sort((a, b) => b.ts - a.ts);
  return [...pinned, ...unpinned];
}

/**
 * Insert or deduplicate an autosaved build while protecting pinned entries
 * from eviction. Deduplicates against all unpinned entries (and avoids
 * duplicating an identical pinned entry).
 */
export function upsertAutosaveHistory(
  history: HistoryItem[],
  nextItem: HistoryItem,
): HistoryItem[] {
  const sig = historySignature(nextItem);
  const { pinned, unpinned } = partitionByPinned(history);

  // If the exact build is already pinned, avoid spawning a duplicate draft card
  if (pinned.some((item) => historySignature(item) === sig)) {
    return history;
  }

  // Deduplicate against all unpinned entries
  const existingIdx = unpinned.findIndex((item) => historySignature(item) === sig);
  if (existingIdx === 0) {
    return history;
  }

  const unpinnedCap = Math.max(0, HISTORY_MAX - pinned.length);
  if (existingIdx > 0) {
    const existing = unpinned[existingIdx];
    const promoted: HistoryItem = {
      ...existing,
      ts: nextItem.ts,
      forms: nextItem.forms,
      style: nextItem.style,
      payload: nextItem.payload,
    };
    const nextUnpinned = [
      promoted,
      ...unpinned.slice(0, existingIdx),
      ...unpinned.slice(existingIdx + 1),
    ].slice(0, unpinnedCap);
    return [...pinned, ...nextUnpinned];
  }

  const nextUnpinned = [nextItem, ...unpinned].slice(0, unpinnedCap);
  return [...pinned, ...nextUnpinned];
}

/** Toggle pin state on a history entry, enforcing PINNED_MAX and re-sorting. */
export function togglePinHistory(
  history: HistoryItem[],
  id: string,
): { items: HistoryItem[]; limitReached?: boolean } {
  const target = history.find((item) => item.id === id);
  if (!target) return { items: history };

  if (target.pinned) {
    const updated = history.map((item) => {
      if (item.id !== id) return item;
      const { pinned: _omit, ...rest } = item;
      void _omit;
      return rest;
    });
    return { items: sortHistory(updated) };
  }

  const pinnedCount = history.reduce((count, item) => count + (item.pinned ? 1 : 0), 0);
  if (pinnedCount >= PINNED_MAX) {
    return { items: history, limitReached: true };
  }

  const updated = history.map((item) =>
    item.id === id ? { ...item, pinned: true } : item,
  );
  return { items: sortHistory(updated) };
}

/** Set or clear a custom label on a history entry. Empty text reverts to default summary. */
export function renameHistoryItem(
  history: HistoryItem[],
  id: string,
  nextLabel: string,
): HistoryItem[] {
  const trimmed = nextLabel.trim().slice(0, HISTORY_LABEL_MAX_LENGTH);
  return history.map((item) => {
    if (item.id !== id) return item;
    if (!trimmed) {
      const { label: _omit, ...rest } = item;
      void _omit;
      return rest;
    }
    return { ...item, label: trimmed };
  });
}

/** Remove all unpinned builds while keeping pinned builds intact. */
export function clearUnpinnedHistory(history: HistoryItem[]): {
  items: HistoryItem[];
  removedCount: number;
  keptCount: number;
} {
  const { pinned, unpinned } = partitionByPinned(history);
  return {
    items: pinned,
    removedCount: unpinned.length,
    keptCount: pinned.length,
  };
}

/** Trim unpinned builds first during IndexedDB quota rescue, protecting pinned builds. */
export function trimHistoryForQuota(history: HistoryItem[]): HistoryItem[] {
  const { pinned, unpinned } = partitionByPinned(history);

  if (unpinned.length > 1) {
    return [...pinned, ...unpinned.slice(0, Math.floor(unpinned.length / 2))];
  }
  if (unpinned.length === 1) {
    return [...pinned];
  }
  if (pinned.length > 1) {
    return pinned.slice(0, Math.max(1, Math.ceil(pinned.length / 2)));
  }
  return history;
}

interface StoredHistoryStyle extends Omit<StyleState, "logo"> {
  logo?: string | null;
  logoRef?: string | null;
}

interface StoredHistoryItem extends Omit<HistoryItem, "style"> {
  style: StoredHistoryStyle;
}

export interface HistoryEnvelopeV2 {
  v: 2;
  logos: Record<string, string>;
  items: StoredHistoryItem[];
}

async function hashLogo(logo: string): Promise<string> {
  const bytes = new TextEncoder().encode(logo);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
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

function normalizeOptionalMetadata(raw: StoredHistoryItem): Pick<HistoryItem, "label" | "pinned"> {
  const meta: Pick<HistoryItem, "label" | "pinned"> = {};
  if (typeof raw.label === "string") {
    const trimmed = raw.label.trim().slice(0, HISTORY_LABEL_MAX_LENGTH);
    if (trimmed) meta.label = trimmed;
  }
  if (raw.pinned === true) {
    meta.pinned = true;
  }
  return meta;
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

function hydrateStoredItems(
  rawItems: unknown[],
  logos?: Record<string, unknown>,
): HistoryItem[] {
  const out: HistoryItem[] = [];
  for (const rawItem of rawItems) {
    if (!isValidStoredItem(rawItem)) continue;
    const { label: _l, pinned: _p, ...base } = rawItem;
    void [_l, _p];
    const metadata = normalizeOptionalMetadata(rawItem);

    if (logos) {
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
        ...base,
        ...metadata,
        style: { ...restStyle, logo: rehydratedLogo } as StyleState,
      });
    } else {
      out.push({
        ...(base as HistoryItem),
        ...metadata,
      });
    }
  }
  return out;
}

/**
 * Unpack either a v2 deduplicated history envelope or a legacy `HistoryItem[]`
 * array into in-memory `HistoryItem[]` records.
 */
export function unpackHistory(stored: unknown): HistoryItem[] {
  if (Array.isArray(stored)) {
    return hydrateStoredItems(stored);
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
    return hydrateStoredItems((stored as { items: unknown[] }).items, logos);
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
