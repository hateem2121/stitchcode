import { useSyncExternalStore } from "react";

export type ThemeId = "alpine" | "teal" | "mint" | "chartreuse" | "cinnabar";

export const DEFAULT_THEME: ThemeId = "alpine";

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tag: string;
  /** swatch preview colours */
  bg: string;
  ink: string;
  accent: string;
}

export const THEMES: ThemeMeta[] = [
  {
    id: "alpine",
    name: "Comelea Alpine",
    tag: "MP-01",
    bg: "#F0EEDF",
    ink: "#1C1C1A",
    accent: "#FE492A",
  },
  {
    id: "teal",
    name: "Teal Wave & Lagoon",
    tag: "MP-02",
    bg: "#D9FAF4",
    ink: "#0F2A2A",
    accent: "#00BFA6",
  },
  {
    id: "mint",
    name: "Fresh Mint & Pine",
    tag: "MP-03",
    bg: "#DFF8EB",
    ink: "#132A22",
    accent: "#19C37D",
  },
  {
    id: "chartreuse",
    name: "Spring Chartreuse",
    tag: "MP-076",
    bg: "#F6F7ED",
    ink: "#001F3F",
    accent: "#DBE64C",
  },
  {
    id: "cinnabar",
    name: "Midnight Cinnabar",
    tag: "MP-05",
    bg: "#FAF5F5",
    ink: "#191815",
    accent: "#E84528",
  },
];

const KEY = "stitchcode:theme";

let currentTheme: ThemeId | null = null;
const themeListeners = new Set<() => void>();

export function getInitialTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const saved = localStorage.getItem(KEY) as ThemeId | null;
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_THEME;
}

export function persistTheme(id: ThemeId) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
}

export function applyTheme(id: ThemeId) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = id;
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function getThemeSnapshot(): ThemeId {
  if (currentTheme === null) {
    currentTheme = getInitialTheme();
  }
  return currentTheme;
}

export function setActiveTheme(id: ThemeId) {
  currentTheme = id;
  applyTheme(id);
  persistTheme(id);
  themeListeners.forEach((l) => l());
}

/**
 * SSR- and hydration-safe theme hook. Renders `DEFAULT_THEME` during SSR and
 * initial hydration so client markup matches server HTML, then syncs with the
 * saved `localStorage` preference.
 */
export function useTheme(): ThemeId {
  return useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    () => DEFAULT_THEME,
  );
}
