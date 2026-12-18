import DOMPurify from "dompurify";

// Initialize DOMPurify once with the window context when this module loads.
DOMPurify.sanitize("");

const SVG_SANITIZE_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
};

/**
 * Sanitizes SVG markup with DOMPurify's SVG and SVG Filters profiles.
 * Returns "" immediately for empty input to avoid unnecessary sanitizer work.
 */
export function sanitizeSvg(svg: string): string {
  if (!svg) return "";
  return DOMPurify.sanitize(svg, SVG_SANITIZE_CONFIG);
}
