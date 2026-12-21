import { describe, it, expect, beforeEach } from "vitest";
import { openVault, vaultGet, vaultSet, __resetVaultForTests } from "./crypto";
import { DEFAULT_FORMS } from "./payloads";
import { DEFAULT_STYLE } from "./style";
import {
  HISTORY_LABEL_MAX_LENGTH,
  HISTORY_VAULT_KEY,
  HISTORY_MAX,
  PINNED_MAX,
  clearUnpinnedHistory,
  getHistoryLabel,
  packHistory,
  renameHistoryItem,
  sortHistory,
  togglePinHistory,
  trimHistoryForQuota,
  unpackHistory,
  upsertAutosaveHistory,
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

  it("handles empty or malformed stored values gracefully", () => {
    expect(unpackHistory(null)).toEqual([]);
    expect(unpackHistory(undefined)).toEqual([]);
    expect(unpackHistory({ v: 99, items: [] })).toEqual([]);
  });

  it("skips invalid records in both legacy arrays and v2 envelopes", () => {
    const valid = makeItem("valid-1", null, 1);
    const invalidRecords: unknown[] = [
      null,
      undefined,
      "not-an-object",
      { id: "missing-fields" },
      { ...valid, id: 123 },
      { ...valid, ts: "1700000000000" },
      { ...valid, style: null },
      { ...valid, forms: null },
    ];

    const fromLegacy = unpackHistory([...invalidRecords, valid]);
    expect(fromLegacy).toEqual([valid]);

    const fromV2 = unpackHistory({
      v: 2,
      logos: {},
      items: [
        ...invalidRecords,
        { ...valid, style: { ...valid.style, logoRef: null } },
      ],
    });
    expect(fromV2).toEqual([valid]);
    expect("logoRef" in fromV2[0].style).toBe(false);
  });

  it("trims and normalizes optional label and pinned metadata across legacy and v2 formats", () => {
    const overlong = `  ${"X".repeat(HISTORY_LABEL_MAX_LENGTH + 15)}  `;
    const expectedTruncated = "X".repeat(HISTORY_LABEL_MAX_LENGTH);
    const base = makeItem("meta-1", null, 1);

    const rawItems = [
      { ...base, id: "trimmed", label: "  Event Badge  ", pinned: true },
      { ...base, id: "overlong", label: overlong, pinned: false },
      { ...base, id: "blank-and-bad-pin", label: "   ", pinned: "yes" },
      { ...base, id: "non-string-label", label: 42 },
    ];

    const checkNormalized = (items: HistoryItem[]) => {
      expect(items.map((x) => x.id)).toEqual([
        "trimmed",
        "overlong",
        "blank-and-bad-pin",
        "non-string-label",
      ]);
      expect(items[0].label).toBe("Event Badge");
      expect(items[0].pinned).toBe(true);
      expect(items[1].label).toBe(expectedTruncated);
      expect("pinned" in items[1]).toBe(false);
      expect("label" in items[2]).toBe(false);
      expect("pinned" in items[2]).toBe(false);
      expect("label" in items[3]).toBe(false);
    };

    checkNormalized(unpackHistory(rawItems));
    checkNormalized(unpackHistory({ v: 2, logos: {}, items: rawItems }));
  });

  it("falls back to inline style.logo in v2 envelopes when logoRef is not a string", () => {
    const inlineLogo = "data:image/png;base64,INLINELOGO==";
    const base = makeItem("inline-v2", inlineLogo, 1);
    const unpacked = unpackHistory({
      v: 2,
      logos: {},
      items: [
        { ...base, id: "null-ref", style: { ...base.style, logoRef: null, logo: inlineLogo } },
        { ...base, id: "omitted-ref", style: { ...base.style, logo: inlineLogo } },
        { ...base, id: "missing-string-ref", style: { ...base.style, logoRef: "missing", logo: inlineLogo } },
      ],
    });

    expect(unpacked).toHaveLength(3);
    expect(unpacked[0].style.logo).toBe(inlineLogo);
    expect("logoRef" in unpacked[0].style).toBe(false);
    expect(unpacked[1].style.logo).toBe(inlineLogo);
    expect("logoRef" in unpacked[1].style).toBe(false);
    expect(unpacked[2].style.logo).toBeNull();
    expect("logoRef" in unpacked[2].style).toBe(false);
  });

  it("persists custom label and pinned metadata alongside SHA-256 deduplicated logos", async () => {
    const sharedLogo = "data:image/png;base64," + "Z".repeat(1024);
    const items: HistoryItem[] = [
      { ...makeItem("pinned-1", sharedLogo, 1), label: "Table Menu QR", pinned: true },
      makeItem("draft-1", sharedLogo, 2),
    ];

    await saveHistory(items);
    const raw = await vaultGet<HistoryEnvelopeV2>(HISTORY_VAULT_KEY);
    expect(Object.keys(raw!.logos)).toHaveLength(1);

    const reloaded = await loadHistory();
    expect(reloaded).toEqual(items);
    expect(getHistoryLabel(reloaded[0])).toBe("Table Menu QR");
    expect(getHistoryLabel(reloaded[1])).toBe("https://stitchcode.run/draft-1");
  });
});

describe("history labeling, pinning, and eviction protection", () => {
  it("caps total history at 30 and never evicts pinned builds across 35+ autosave edits", () => {
    expect(HISTORY_MAX).toBe(30);
    expect(PINNED_MAX).toBe(20);

    let history: HistoryItem[] = [
      { ...makeItem("keep-me", null, 0), label: "Final Print QR", pinned: true },
    ];

    for (let i = 1; i <= 35; i++) {
      history = upsertAutosaveHistory(history, makeItem(`edit-${i}`, null, i));
    }

    expect(history).toHaveLength(HISTORY_MAX);
    expect(history[0].id).toBe("keep-me");
    expect(history[0].pinned).toBe(true);
    expect(history[0].label).toBe("Final Print QR");
    // Newest unpinned edit sits right after pinned items
    expect(history[1].id).toBe("edit-35");
  });

  it("deduplicates against all unpinned entries (not just top item) and preserves custom labels", () => {
    let history: HistoryItem[] = [];
    history = upsertAutosaveHistory(history, makeItem("a", null, 1));
    history = renameHistoryItem(history, "a", "Custom A");
    history = upsertAutosaveHistory(history, makeItem("b", null, 2));
    history = upsertAutosaveHistory(history, makeItem("c", null, 3));

    // Re-saving signature of "a" promotes it without creating a duplicate
    const againA = { ...makeItem("a-new-id", null, 4), forms: history[2].forms, payload: history[2].payload };
    history = upsertAutosaveHistory(history, againA);

    expect(history).toHaveLength(3);
    expect(history[0].id).toBe("a");
    expect(history[0].label).toBe("Custom A");
    expect(history[0].ts).toBe(againA.ts);
  });

  it("sorts pinned builds ahead of unpinned builds and enforces PINNED_MAX = 20", () => {
    let history = Array.from({ length: 22 }, (_, i) => makeItem(`item-${i}`, null, i));
    history = sortHistory(history);

    for (let i = 0; i < PINNED_MAX; i++) {
      const res = togglePinHistory(history, `item-${i}`);
      expect(res.items.find((x) => x.id === `item-${i}`)?.pinned).toBe(true);
      expect(res.limitReached).toBeUndefined();
      history = res.items;
    }

    // 21st pin is rejected with limitReached
    const overLimit = togglePinHistory(history, "item-20");
    expect(overLimit.limitReached).toBe(true);
    expect(overLimit.items.filter((x) => x.pinned)).toHaveLength(PINNED_MAX);

    // Unpinning returns item to unpinned group
    const unpinned = togglePinHistory(history, "item-0");
    expect(unpinned.items.find((x) => x.id === "item-0")?.pinned).toBeUndefined();
    expect(unpinned.items.filter((x) => x.pinned)).toHaveLength(PINNED_MAX - 1);
  });

  it("sorts pinned before unpinned newest-first without mutating the input array", () => {
    const input: HistoryItem[] = [
      makeItem("u-old", null, 1),
      { ...makeItem("p-old", null, 2), pinned: true },
      makeItem("u-new", null, 4),
      { ...makeItem("p-new", null, 3), pinned: true },
    ];
    const originalOrder = input.map((item) => item.id);

    const sorted = sortHistory(input);

    expect(sorted).not.toBe(input);
    expect(sorted.map((item) => item.id)).toEqual(["p-new", "p-old", "u-new", "u-old"]);
    expect(input.map((item) => item.id)).toEqual(originalOrder);
  });

  it("reverts to summarize() default when custom label is cleared", () => {
    const base = [makeItem("r1", null, 1)];
    const renamed = renameHistoryItem(base, "r1", "  Event Poster  ");
    expect(renamed[0].label).toBe("Event Poster");
    expect(getHistoryLabel(renamed[0])).toBe("Event Poster");

    const cleared = renameHistoryItem(renamed, "r1", "   ");
    expect("label" in cleared[0]).toBe(false);
    expect(getHistoryLabel(cleared[0])).toBe("https://stitchcode.run/r1");
  });

  it("clears unpinned entries while keeping pinned entries intact", () => {
    const items: HistoryItem[] = [
      { ...makeItem("p1", null, 1), pinned: true },
      makeItem("u1", null, 2),
      makeItem("u2", null, 3),
    ];

    const res = clearUnpinnedHistory(items);
    expect(res.removedCount).toBe(2);
    expect(res.keptCount).toBe(1);
    expect(res.items.map((x) => x.id)).toEqual(["p1"]);
  });

  it("trims unpinned entries before pinned entries during quota rescue", () => {
    const items: HistoryItem[] = [
      { ...makeItem("p1", null, 1), pinned: true },
      { ...makeItem("p2", null, 2), pinned: true },
      makeItem("u1", null, 3),
      makeItem("u2", null, 4),
      makeItem("u3", null, 5),
      makeItem("u4", null, 6),
    ];

    const trimmed = trimHistoryForQuota(items);
    expect(trimmed.filter((x) => x.pinned).map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(trimmed.filter((x) => !x.pinned)).toHaveLength(2);

    // With only 1 unpinned item left, quota rescue sheds that unpinned item and keeps all pinned
    const trimmedAgain = trimHistoryForQuota([items[0], items[1], items[2]]);
    expect(trimmedAgain.map((x) => x.id)).toEqual(["p1", "p2"]);
  });
});
