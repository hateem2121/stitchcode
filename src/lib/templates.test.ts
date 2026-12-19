import { describe, it, expect, beforeEach } from "vitest";
import {
  openVault,
  unlockVault,
  setPassphrase,
  vaultGet,
  vaultSet,
  __resetVaultForTests,
} from "./crypto";
import { DEFAULT_STYLE, type StyleState } from "./style";
import {
  TEMPLATES_VAULT_KEY,
  TEMPLATES_MAX,
  packTemplates,
  unpackTemplates,
  loadTemplates,
  saveTemplates,
  styleMatchesTemplate,
  normalizeTemplateName,
  type BrandTemplate,
  type TemplatesEnvelopeV2,
} from "./templates";

async function resetVault(): Promise<void> {
  __resetVaultForTests();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase("stitchcode-vault");
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

function makeTemplate(
  id: string,
  name: string,
  styleOverrides: Partial<StyleState> = {},
  index = 0,
): BrandTemplate {
  return {
    id,
    name,
    ts: 1_700_000_000_000 + index * 1000,
    style: {
      ...DEFAULT_STYLE,
      ...styleOverrides,
    },
  };
}

beforeEach(async () => {
  localStorage.clear();
  await resetVault();
  await openVault();
});

describe("brand templates persistence (v2 logo deduplication)", () => {
  it("persists and rehydrates all StyleState fields including logo, tuning, frame, dotGain, and PDF settings", async () => {
    const fullCustomStyle: StyleState = {
      ec: "H",
      margin: 6,
      fg: "#16336f",
      bg: "#eef2fb",
      transparentBg: true,
      dotStyle: "rounded",
      cornerStyle: "rounded",
      logo: "data:image/png;base64,CUSTOMLOGO1234==",
      logoMode: "inlay",
      logoScale: 0.42,
      logoThreshold: 0.65,
      logoBrightness: 1.8,
      logoContrast: 1.4,
      logoFade: 0.35,
      logoEdge: "ordered",
      frameStyle: "bottom",
      frameText: "RUN APPAREL",
      dotGain: 0.06,
      pdfWidthMm: 75,
      pdfCropMarks: false,
      exportPx: 2048,
    };
    const tpl = makeTemplate("tpl-full", "Run Apparel Tag", fullCustomStyle);

    await saveTemplates([tpl]);
    const loaded = await loadTemplates();
    expect(loaded).toEqual([tpl]);
    expect("logoRef" in loaded[0].style).toBe(false);
    expect(styleMatchesTemplate(fullCustomStyle, loaded[0].style)).toBe(true);
    expect(styleMatchesTemplate({ ...fullCustomStyle, dotGain: 0.08 }, loaded[0].style)).toBe(false);
  });

  it("deduplicates a shared logo data URL by SHA-256 across up to TEMPLATES_MAX templates", async () => {
    const sharedLogo = "data:image/png;base64," + "Z".repeat(2048);
    const items = Array.from({ length: TEMPLATES_MAX }, (_, i) =>
      makeTemplate(`tpl-${i}`, `Brand ${i + 1}`, { logo: sharedLogo, fg: "#16336f" }, i),
    );

    await saveTemplates(items);

    const raw = await vaultGet<TemplatesEnvelopeV2>(TEMPLATES_VAULT_KEY);
    expect(raw).not.toBeNull();
    expect(raw?.v).toBe(2);
    expect(Object.keys(raw!.logos)).toHaveLength(1);
    const [hash, storedLogo] = Object.entries(raw!.logos)[0];
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(storedLogo).toBe(sharedLogo);
    expect(raw!.items).toHaveLength(TEMPLATES_MAX);
    for (const storedItem of raw!.items) {
      expect(storedItem.style.logoRef).toBe(hash);
      expect(storedItem.style.logo).toBeUndefined();
    }

    const rehydrated = await loadTemplates();
    expect(rehydrated).toEqual(items);
  });

  it("drops orphaned logos when templates are deleted", async () => {
    const logoA = "data:image/png;base64," + "A".repeat(256);
    const logoB = "data:image/png;base64," + "B".repeat(256);

    const initial = [
      makeTemplate("t1", "Alpha", { logo: logoA }, 1),
      makeTemplate("t2", "Beta", { logo: logoB }, 2),
    ];
    await saveTemplates(initial);

    let raw = await vaultGet<TemplatesEnvelopeV2>(TEMPLATES_VAULT_KEY);
    expect(Object.keys(raw!.logos)).toHaveLength(2);

    await saveTemplates([initial[0]]);
    raw = await vaultGet<TemplatesEnvelopeV2>(TEMPLATES_VAULT_KEY);
    expect(Object.keys(raw!.logos)).toHaveLength(1);
    expect(Object.values(raw!.logos)).toEqual([logoA]);
  });

  it("merges partial stored styles onto DEFAULT_STYLE and guards missing/prototype logoRef", async () => {
    const tpl = makeTemplate("t1", "Minimal", { logo: "data:image/png;base64,AAAA" });
    const packed = await packTemplates([tpl]);
    const broken: TemplatesEnvelopeV2 = {
      v: 2,
      logos: {},
      items: [
        packed.items[0],
        {
          id: "proto",
          name: "Proto Ref",
          ts: 12345,
          style: {
            ...packed.items[0].style,
            logoRef: "constructor",
          },
        },
      ],
    };

    await vaultSet(TEMPLATES_VAULT_KEY, broken);
    const loaded = await loadTemplates();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].style.logo).toBeNull();
    expect(loaded[1].style.logo).toBeNull();
  });

  it("encrypts saved templates with passphrase protection and reveals them after unlock", async () => {
    const tpl = makeTemplate("secret-tpl", "Client Secret", { fg: "#c22e12", frameStyle: "box" });
    await saveTemplates([tpl]);

    const protectedOk = await setPassphrase("correct-horse-battery");
    expect(protectedOk).toBe(true);

    // Simulate reload: reset in-memory vault cache so vault starts locked
    __resetVaultForTests();
    const status = await openVault();
    expect(status).toBe("locked");
    expect(await loadTemplates()).toEqual([]);

    const unlocked = await unlockVault("correct-horse-battery");
    expect(unlocked).toBe(true);
    expect(await loadTemplates()).toEqual([tpl]);
  });

  it("handles malformed stored values and normalizes template names", () => {
    expect(unpackTemplates(null)).toEqual([]);
    expect(unpackTemplates(undefined)).toEqual([]);
    expect(unpackTemplates({ v: 99, items: [] })).toEqual([]);
    expect(normalizeTemplateName("   Run Apparel Tag   ")).toBe("Run Apparel Tag");
    expect(normalizeTemplateName("A".repeat(60))).toHaveLength(40);
  });
});
