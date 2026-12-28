import DOMPurify from "dompurify";

const EXTERNAL_REF_RE = /^\s*(?:https?:|\/\/)/i;
const EXTERNAL_URL_TEST_RE = /url\s*\(\s*['"]?\s*(?:https?:|\/\/)[^)]*\)/i;
const EXTERNAL_URL_REPLACE_RE = /url\s*\(\s*['"]?\s*(?:https?:|\/\/)[^)]*\)/gi;
const CSS_IMPORT_TEST_RE = /@import\b[^;]*(?:;|$)/i;
const CSS_IMPORT_REPLACE_RE = /@import\b[^;]*(?:;|$)/gi;

let hooksRegistered = false;
function ensureHooks(): void {
  if (hooksRegistered) return;
  hooksRegistered = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) return;
    /* Inspect EVERY attribute on the element so external network URLs cannot hide
       in presentation attributes (fill, stroke, filter, clip-path, mask, marker-*,
       cursor) or link attributes (href, xlink:href, src). */
    const attrs = Array.from(node.attributes);
    for (const { name, value } of attrs) {
      const lower = name.toLowerCase();
      if (lower === "style") {
        if (EXTERNAL_URL_TEST_RE.test(value) || CSS_IMPORT_TEST_RE.test(value)) {
          const cleaned = value
            .replace(CSS_IMPORT_REPLACE_RE, "")
            .replace(EXTERNAL_URL_REPLACE_RE, "none")
            .trim();
          if (cleaned) node.setAttribute(name, cleaned);
          else node.removeAttribute(name);
        }
        continue;
      }
      if (
        (lower === "href" || lower === "xlink:href" || lower === "src") &&
        EXTERNAL_REF_RE.test(value)
      ) {
        node.removeAttribute(name);
        continue;
      }
      if (EXTERNAL_URL_TEST_RE.test(value)) {
        node.removeAttribute(name);
      }
    }
  });
  DOMPurify.addHook("uponSanitizeElement", (node) => {
    if (node instanceof Element && node.tagName.toLowerCase() === "style" && node.textContent) {
      node.textContent = node.textContent
        .replace(CSS_IMPORT_REPLACE_RE, "")
        .replace(EXTERNAL_URL_REPLACE_RE, "none");
    }
  });
}

// Initialize DOMPurify once with the window context when this module loads.
ensureHooks();
DOMPurify.sanitize("");

const SVG_SANITIZE_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
};

/**
 * Sanitizes SVG markup with DOMPurify's SVG and SVG Filters profiles and strips
 * external network references (`http://`, `https://`, `//`, `@import`) so saved
 * SVGs remain 100% self-contained and tracker-free.
 */
export function sanitizeSvg(svg: string): string {
  if (!svg) return "";
  ensureHooks();
  return DOMPurify.sanitize(svg, SVG_SANITIZE_CONFIG);
}
