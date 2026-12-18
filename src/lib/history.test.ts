import { describe, it, expect, beforeEach } from "vitest";
import { openVault, vaultGet, vaultSet, __resetVaultForTests } from "./crypto";
import { DEFAULT_FORMS } from "./payloads";
import { DEFAULT_STYLE } from "./style";
import {
  HISTORY_VAULT_KEY,
  HISTORY_MAX,
  packHistory,
  unpackHistory,
  loadHistory,
  saveHistory,
  type HistoryEnvelopeV2,
  type HistoryItem,
} from "./history";

async function resetVault(): Promise<void> {
  __resetVaultForTests();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase("stitchcode-vault");
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

function makeItem(id: string, logo: string | null, index = 0): HistoryItem {
  return {
    id,
    ts: 1_700_000_000_000 + index * 1000,
    type: "url",
    forms: {
      ...DEFAULT_FORMS,
      url: `https://stitchcode.run/${id}`,
    },
    style: {
      ...DEFAULT_STYLE,
      logo,
    },
    payload: `https://stitchcode.run/${id}`,
  };
}

beforeEach(async () => {
  localStorage.clear();
  await resetVault();
  await openVault();
});

describe("history persistence v2 (logo deduplication)", () => {
  it("stores a shared logo data URL once across 8 builds and rehydrates identically", async () => {
    const sharedLogo = "data:image/png;base64," + "A".repeat(4096);
    const items = Array.from({ length: HISTORY_MAX }, (_, i) =>
      makeItem(`build-${i}`, sharedLogo, i),
    );

    await saveHistory(items);

    const raw = await vaultGet<HistoryEnvelopeV2>(HISTORY_VAULT_KEY);
    expect(raw).not.toBeNull();
    expect(raw?.v).toBe(2);
    expect(Object.keys(raw!.logos)).toHaveLength(1);
    const [hash, storedLogo] = Object.entries(raw!.logos)[0];
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedLogo).toBe(sharedLogo);
    expect(raw!.items).toHaveLength(HISTORY_MAX);
    for (const storedItem of raw!.items) {
      expect(storedItem.style.logoRef).toBe(hash);
      expect(storedItem.style.logo).toBeUndefined();
    }

    const rehydrated = await loadHistory();
    expect(rehydrated).toEqual(items);
    for (const item of rehydrated) {
      expect("logoRef" in item.style).toBe(false);
    }
  });

  it("drops orphaned logos when builds are evicted or removed", async () => {
    const logoA = "data:image/png;base64," + "A".repeat(512);
    const logoB = "data:image/png;base64," + "B".repeat(512);

    const initial = [
      makeItem("b1", logoA, 1),
      makeItem("b2", logoA, 2),
      makeItem("b3", logoB, 3),
    ];
    await saveHistory(initial);

    let raw = await vaultGet<HistoryEnvelopeV2>(HISTORY_VAULT_KEY);
    expect(Object.keys(raw!.logos)).toHaveLength(2);

    // Evict b3 (the only item referencing logoB)
    const afterEviction = initial.slice(0, 2);
    await saveHistory(afterEviction);

    raw = await vaultGet<HistoryEnvelopeV2>(HISTORY_VAULT_KEY);
    expect(Object.keys(raw!.logos)).toHaveLength(1);
    expect(Object.values(raw!.logos)).toEqual([logoA]);
    expect(await loadHistory()).toEqual(afterEviction);
  });

  it("sets style.logo to null without throwing when a logoRef is missing", async () => {
    const item = makeItem("missing-ref", "data:image/png;base64,AAAA", 0);
    const packed = await packHistory([item]);
    // Corrupt the envelope by removing the referenced logo and adding a prototype key ref
    const broken: HistoryEnvelopeV2 = {
      v: 2,
      logos: {},
      items: [
        packed.items[0],
        {
          ...packed.items[0],
          id: "proto-ref",
          style: { ...packed.items[0].style, logoRef: "toString" },
        },
      ],
    };

    await vaultSet(HISTORY_VAULT_KEY, broken);
    const loaded = await loadHistory();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].style.logo).toBeNull();
    expect(loaded[1].style.logo).toBeNull();
  });

  it("loads legacy HistoryItem[] arrays and upgrades to v2 envelope on next save", async () => {
    const logo = "data:image/png;base64,LEGACYLOGO==";
    const legacyItems = [makeItem("legacy-1", logo, 1), makeItem("legacy-2", null, 2)];

    // Store raw legacy array directly in the vault
    await vaultSet(HISTORY_VAULT_KEY, legacyItems);

    const loaded = await loadHistory();
    expect(loaded).toEqual(legacyItems);

    // Next save transparently upgrades to v2 envelope
    await saveHistory(loaded);
    const raw = await vaultGet<HistoryEnvelopeV2>(HISTORY_VAULT_KEY);
    expect(raw?.v).toBe(2);
    expect(Object.values(raw!.logos)).toEqual([logo]);
    expect(await loadHistory()).toEqual(legacyItems);
  });

  it("defaults missing transparentBg to false for legacy records and round-trips transparentBg: true", async () => {
    const legacy = makeItem("legacy-no-tbg", null, 0);
    const { transparentBg: _omitted, ...legacyStyleWithoutFlag } = legacy.style;
    void _omitted;
    const legacyRecord = { ...legacy, style: legacyStyleWithoutFlag };
    const transparentItem: HistoryItem = {
      ...makeItem("transparent-build", null, 1),
      style: { ...DEFAULT_STYLE, transparentBg: true },
    };

    await vaultSet(HISTORY_VAULT_KEY, [legacyRecord]);
    const loadedLegacy = await loadHistory();
    expect(loadedLegacy).toHaveLength(1);
    expect(loadedLegacy[0].style.transparentBg).toBe(false);

    await saveHistory([transparentItem, loadedLegacy[0]]);
    const reloaded = await loadHistory();
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0].style.transparentBg).toBe(true);
    expect(reloaded[1].style.transparentBg).toBe(false);
  });

  it("handles empty or malformed stored values gracefully", () => {
    expect(unpackHistory(null)).toEqual([]);
    expect(unpackHistory(undefined)).toEqual([]);
    expect(unpackHistory({ v: 99, items: [] })).toEqual([]);
  });
});
