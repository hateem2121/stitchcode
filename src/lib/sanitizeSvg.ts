import DOMPurify from "dompurify";
import { isSafeImageDataUri } from "./qr";

// Initialize DOMPurify once with the window context when this module loads.
DOMPurify.sanitize("");

// Strictly gate `<image href>` / `xlink:href` to safe inline `data:image/` URIs
// so Color badge logos pass through while external URLs (http:, https:, //,
// relative paths, or javascript:) are always stripped.
DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
  if (
    node.nodeName.toLowerCase() === "image" &&
    (data.attrName === "href" || data.attrName === "xlink:href")
  ) {
    if (!isSafeImageDataUri(data.attrValue)) {
      data.keepAttr = false;
    }
  }
});

const SVG_SANITIZE_CONFIG = {
  USE_PROFILES: { svg: true, svgFilters: true },
  // Permit safe inline image data URIs and non-scheme SVG attribute values
  // (like viewBox / path `d`), while rejecting external http(s): / javascript: schemes.
  ALLOWED_URI_REGEXP:
    /^(?:data:image\/(?:png|jpe?g|gif|webp|svg\+xml)(?:;charset=[^;,]+)?(?:;base64)?,|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
};

/**
 * Sanitizes SVG markup with DOMPurify's SVG and SVG Filters profiles.
 * Returns "" immediately for empty input to avoid unnecessary sanitizer work.
 */
export function sanitizeSvg(svg: string): string {
  if (!svg) return "";
  return DOMPurify.sanitize(svg, SVG_SANITIZE_CONFIG);
}
