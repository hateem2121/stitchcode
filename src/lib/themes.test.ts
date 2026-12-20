import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { THEMES, applyTheme, getInitialTheme, persistTheme } from "./themes";

function parseThemeTokens(css: string): Record<string, Record<string, string>> {
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rootVars: Record<string, string> = {};
  const themeVars: Record<string, Record<string, string>> = {};

  const blockRe = /([^{}]+)\{([^{}]+)\}/g;
  for (const match of cleaned.matchAll(blockRe)) {
    const selectors = match[1].split(",").map((s) => s.trim());
    const body = match[2];
    const decls: Record<string, string> = {};
    for (const declMatch of body.matchAll(/(--t-[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      decls[declMatch[1]] = declMatch[2].trim();
    }
    if (Object.keys(decls).length === 0) continue;

    for (const selector of selectors) {
      if (selector === ":root") {
        Object.assign(rootVars, decls);
      }
      const themeMatch = selector.match(/^\[data-theme="([^"]+)"\]$/);
      if (themeMatch) {
        const id = themeMatch[1];
        themeVars[id] = { ...(themeVars[id] ?? {}), ...decls };
      }
    }
  }

  const resolved: Record<string, Record<string, string>> = {};
  for (const [id, overrides] of Object.entries(themeVars)) {
    const merged = { ...rootVars, ...overrides };
    const resolveValue = (value: string, depth = 0): string => {
      if (depth > 8) return value;
      const varMatch = value.match(/^var\((--t-[a-z0-9-]+)\)$/i);
      if (!varMatch) return value;
      const target = merged[varMatch[1]];
      return target ? resolveValue(target, depth + 1) : value;
    };
    resolved[id] = Object.fromEntries(
      Object.entries(merged).map(([key, val]) => [key, resolveValue(val)]),
    );
  }
  return resolved;
}

function relativeLuminance(hex: string): number {
  const normalized = hex.replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(normalized)) {
    throw new Error(`Expected 6-digit hex color, received "${hex}"`);
  }
  const channels = [0, 2, 4].map((offset) => {
    const srgb = Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const originalMatchMedia = window.matchMedia;

function mockColorScheme(dark: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(prefers-color-scheme: dark)" ? dark : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe("themes", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.head.innerHTML =
      '<meta name="theme-color" content="#f0eedf" /><meta name="color-scheme" content="light dark" />';
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  it("preserves all 5 light themes and registers the charcoal dark theme", () => {
    const ids = THEMES.map((t) => t.id);
    expect(ids).toEqual(["alpine", "teal", "mint", "chartreuse", "cinnabar", "charcoal"]);
    const dark = THEMES.find((t) => t.id === "charcoal");
    expect(dark?.colorScheme).toBe("dark");
    for (const lightId of ["alpine", "teal", "mint", "chartreuse", "cinnabar"]) {
      expect(THEMES.find((t) => t.id === lightId)?.colorScheme).toBe("light");
    }
  });

  it("auto-selects charcoal when prefers-color-scheme: dark and no saved preference exists", () => {
    mockColorScheme(true);
    expect(getInitialTheme()).toBe("charcoal");
  });

  it("falls back to alpine when prefers-color-scheme: light and no saved preference exists", () => {
    mockColorScheme(false);
    expect(getInitialTheme()).toBe("alpine");
  });

  it("respects a saved light theme even when prefers-color-scheme: dark", () => {
    mockColorScheme(true);
    persistTheme("teal");
    expect(getInitialTheme()).toBe("teal");
  });

  it("syncs data-theme, meta[name=theme-color], and meta[name=color-scheme] in applyTheme", () => {
    applyTheme("charcoal");
    expect(document.documentElement.dataset.theme).toBe("charcoal");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#121316");
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("dark");

    applyTheme("alpine");
    expect(document.documentElement.dataset.theme).toBe("alpine");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#F0EEDF");
    expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute("content")).toBe("light");
  });

  it("meets WCAG 2.2 AA (4.5:1) for accent, chrome text, and inverted status tokens across all six themes", () => {
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    const themeTokens = parseThemeTokens(css);
    const expectedIds = ["alpine", "teal", "mint", "chartreuse", "cinnabar", "charcoal"] as const;

    expect(THEMES.map((t) => t.id)).toEqual([...expectedIds]);

    for (const id of expectedIds) {
      const tokens = themeTokens[id];
      expect(tokens, `Missing CSS theme block for [data-theme="${id}"]`).toBeDefined();

      const accentInkOnAccent = contrastRatio(tokens["--t-accent-ink"], tokens["--t-accent"]);
      const chromeInkOnChromeBg = contrastRatio(tokens["--t-chrome-ink"], tokens["--t-chrome-bg"]);
      const infoInvOnChromeBg = contrastRatio(tokens["--t-info-inv"], tokens["--t-chrome-bg"]);
      const okInvOnChromeBg = contrastRatio(tokens["--t-ok-inv"], tokens["--t-chrome-bg"]);
      const dangerInvOnChromeBg = contrastRatio(tokens["--t-danger-inv"], tokens["--t-chrome-bg"]);

      expect(
        accentInkOnAccent,
        `${id}: --t-accent-ink (${tokens["--t-accent-ink"]}) on --t-accent (${tokens["--t-accent"]})`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        chromeInkOnChromeBg,
        `${id}: --t-chrome-ink (${tokens["--t-chrome-ink"]}) on --t-chrome-bg (${tokens["--t-chrome-bg"]})`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        infoInvOnChromeBg,
        `${id}: --t-info-inv (${tokens["--t-info-inv"]}) on --t-chrome-bg (${tokens["--t-chrome-bg"]})`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        okInvOnChromeBg,
        `${id}: --t-ok-inv (${tokens["--t-ok-inv"]}) on --t-chrome-bg (${tokens["--t-chrome-bg"]})`,
      ).toBeGreaterThanOrEqual(4.5);

      expect(
        dangerInvOnChromeBg,
        `${id}: --t-danger-inv (${tokens["--t-danger-inv"]}) on --t-chrome-bg (${tokens["--t-chrome-bg"]})`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("preserves light-theme semantic token parity and enforces dark scrim polarity and visible shadows across all themes", () => {
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    const themeTokens = parseThemeTokens(css);
    const lightIds = ["alpine", "teal", "mint", "chartreuse", "cinnabar"] as const;

    for (const id of lightIds) {
      const tokens = themeTokens[id];
      expect(tokens["--t-scrim"], `${id}: --t-scrim should equal --t-ink`).toBe(tokens["--t-ink"]);
      expect(tokens["--t-chrome-bg"], `${id}: --t-chrome-bg should equal --t-ink`).toBe(tokens["--t-ink"]);
      expect(tokens["--t-chrome-ink"], `${id}: --t-chrome-ink should equal --t-bg`).toBe(tokens["--t-bg"]);
      expect(tokens["--t-chrome-border"], `${id}: --t-chrome-border should equal --t-ink`).toBe(tokens["--t-ink"]);
      expect(tokens["--t-paper-border"], `${id}: --t-paper-border should equal --t-ink`).toBe(tokens["--t-ink"]);
    }

    const charcoal = themeTokens.charcoal;
    expect(
      relativeLuminance(charcoal["--t-scrim"]),
      `charcoal: --t-scrim (${charcoal["--t-scrim"]}) should stay dark`,
    ).toBeLessThan(0.05);
    expect(
      relativeLuminance(charcoal["--t-chrome-bg"]),
      `charcoal: --t-chrome-bg (${charcoal["--t-chrome-bg"]}) should stay dark`,
    ).toBeLessThan(0.05);
    expect(
      relativeLuminance(charcoal["--t-paper-border"]),
      `charcoal: --t-paper-border (${charcoal["--t-paper-border"]}) should stay dark`,
    ).toBeLessThan(0.05);

    for (const id of [...lightIds, "charcoal"] as const) {
      const tokens = themeTokens[id];
      const shadow = tokens["--t-shadow"] ?? tokens["--t-ink"];
      const shadowOnBg = contrastRatio(shadow, tokens["--t-bg"]);
      const shadowOnSurface = contrastRatio(shadow, tokens["--t-surface"]);

      expect(
        shadowOnBg,
        `${id}: shadow (${shadow}) on --t-bg (${tokens["--t-bg"]})`,
      ).toBeGreaterThanOrEqual(3.0);

      expect(
        shadowOnSurface,
        `${id}: shadow (${shadow}) on --t-surface (${tokens["--t-surface"]})`,
      ).toBeGreaterThanOrEqual(3.0);
    }
  });
});
