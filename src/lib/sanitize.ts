import DOMPurify from "dompurify";

const SVG_SANITIZE_CONFIG = { USE_PROFILES: { svg: true, svgFilters: true } };

type ServerSanitizer = (svg: string) => string;
let serverSanitizer: ServerSanitizer | null = null;

/**
 * Registers an optional build-time sanitizer (e.g. DOMPurify backed by jsdom)
 * so SSR pre-rendered SVG markup matches browser DOMPurify serialization
 * byte-for-byte during React hydration.
 */
export function setServerSanitizer(fn: ServerSanitizer | null) {
  serverSanitizer = fn;
}

/**
 * Sanitizes an SVG string with DOMPurify in browser environments (or the
 * registered build-time sanitizer during Node.js SSR).
 */
export function sanitizeSVG(svg: string): string {
  if (!svg) return "";
  if (typeof window !== "undefined" && typeof DOMPurify.sanitize === "function") {
    return DOMPurify.sanitize(svg, SVG_SANITIZE_CONFIG);
  }
  if (serverSanitizer) {
    return serverSanitizer(svg);
  }
  return svg;
}
