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

function parseColorToLinearRgb(color: string): [number, number, number] {
  const trimmed = color.trim();
  const hexMatch = trimmed.match(/^#?([0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    return [0, 2, 4].map((offset) => {
      const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
  }

  const oklchMatch = trimmed.match(
    /^oklch\(\s*([0-9.]+)(%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?\s*\)$/i,
  );
  if (oklchMatch) {
    const L = oklchMatch[2] === "%" ? Number(oklchMatch[1]) / 100 : Number(oklchMatch[1]);
    const C = Number(oklchMatch[3]);
    const hRad = (Number(oklchMatch[4]) * Math.PI) / 180;
    const a = C * Math.cos(hRad);
    const b = C * Math.sin(hRad);

    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const r = Math.min(1, Math.max(0, +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s));
    const g = Math.min(1, Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s));
    const bl = Math.min(1, Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s));
    return [r, g, bl];
  }

  throw new Error(`Expected 6-digit hex or oklch() color, received "${color}"`);
}

function relativeLuminance(color: string): number {
  const [r, g, b] = parseColorToLinearRgb(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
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

  it("meets WCAG 2.2 AA (4.5:1) across all six themes for accent, chrome, active controls, body ink, and muted copy", () => {
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    const themeTokens = parseThemeTokens(css);
    const expectedIds = ["alpine", "teal", "mint", "chartreuse", "cinnabar", "charcoal"] as const;

    expect(THEMES.map((t) => t.id)).toEqual([...expectedIds]);

    for (const id of expectedIds) {
      const tokens = themeTokens[id];
      expect(tokens, `Missing CSS theme block for [data-theme="${id}"]`).toBeDefined();

      const pairs: Array<[string, string]> = [
        ["--t-accent-ink", "--t-accent"],
        ["--t-info-inv", "--t-chrome"],
        ["--t-chrome-ink", "--t-chrome"],
        ["--t-active-ink", "--t-active-bg"],
        ["--t-ink", "--t-bg"],
        ["--t-ink-muted", "--t-surface"],
      ];

      for (const [fgKey, bgKey] of pairs) {
        const ratio = contrastRatio(tokens[fgKey], tokens[bgKey]);
        expect(
          ratio,
          `${id}: ${fgKey} (${tokens[fgKey]}) on ${bgKey} (${tokens[bgKey]}) = ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
