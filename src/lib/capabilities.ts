/**
 * Shared prepress capability limits and format lists consumed by runtime code,
 * SEO/AI discovery metadata (`src/data/siteMetadata.ts`), and parity tests.
 *
 * IMPORTANT: Keep this module 100% dependency-free (no browser, DOM, Canvas,
 * WASM, or third-party imports) because `vite.config.ts` loads
 * `src/data/siteMetadata.ts` directly in Node.js during production builds.
 */

/** Minimum ISO 18004 quiet zone (in modules) enforced on all exports. */
export const MIN_EXPORT_MARGIN = 4;

/** Allowed PNG export pixel width range to prevent canvas memory exhaustion. */
export const MIN_EXPORT_PX = 128;
export const MAX_EXPORT_PX = 4096;

/** Allowed physical print width range (mm) for vector PDF and EPS exports. */
export const MIN_PRINT_WIDTH_MM = 20;
export const MAX_PRINT_WIDTH_MM = 300;

/** Maximum rows per offline Batch CSV/TSV to ZIP export. */
export const BATCH_MAX_ROWS = 500;

/** Supported output formats for offline Batch CSV/TSV to ZIP exports. */
export const BATCH_FORMATS = ["svg", "png", "pdf", "eps", "svg+png"] as const;
export type BatchFormat = (typeof BATCH_FORMATS)[number];

/** One-click call-to-action frame caption presets in Print Pro. */
export const CTA_PRESETS = ["SCAN ME", "VIEW MENU", "ORDER HERE", "GET APP", "JOIN WI-FI"] as const;
