/* ------------------------------------------------------------------ */
/* Canonical site origin — single source of truth for runtime URLs     */
/* ------------------------------------------------------------------ */

import { DEFAULT_SITE_URL, normalizeSiteUrl } from "../data/siteMetadata";

export { DEFAULT_SITE_URL, normalizeSiteUrl };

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
