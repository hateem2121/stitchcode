/* ------------------------------------------------------------------ */
/* Canonical site origin — single source of truth for runtime URLs     */
/* ------------------------------------------------------------------ */

export const DEFAULT_SITE_URL = "https://run-apparel.github.io/stitchcode/";

/**
 * Normalize a configured canonical site origin so it always ends with a single
 * trailing slash. Empty, whitespace-only, or slash-only values fall back to
 * {@link DEFAULT_SITE_URL}.
 */
export function normalizeSiteUrl(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  return trimmed ? `${trimmed}/` : DEFAULT_SITE_URL;
}

export const SITE_URL = normalizeSiteUrl(import.meta.env.VITE_SITE_URL);

/**
 * Resolve a relative path against the canonical site origin without producing
 * double slashes.
 */
export function siteUrl(path = "", base = SITE_URL): string {
  const normalizedBase = normalizeSiteUrl(base);
  const cleanPath = path.replace(/^\/+/, "");
  return cleanPath ? `${normalizedBase}${cleanPath}` : normalizedBase;
}
