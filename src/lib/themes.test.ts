import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { THEMES, applyTheme, getInitialTheme, persistTheme } from "./themes";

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
});
