/**
 * Bounded in-memory LRU cache of sanitized thumbnail SVG strings keyed by
 * `historySignature(item)`. Prevents redundant `renderStyledSVG` and DOMPurify
 * passes when cards are pinned, unpinned, renamed, or remounted.
 */
export const THUMB_CACHE_MAX = 60;

const thumbCache = new Map<string, string>();

/** Pure lookup safe to call during React render (does not mutate LRU order). */
export function peekCachedThumbnail(signature: string): string | undefined {
  return thumbCache.get(signature);
}

/** Promotes an existing entry to most-recently-used. */
export function touchCachedThumbnail(signature: string): void {
  const val = thumbCache.get(signature);
  if (val === undefined) return;
  thumbCache.delete(signature);
  thumbCache.set(signature, val);
}

/** Stores a sanitized SVG string in the bounded LRU cache. */
export function setCachedThumbnail(signature: string, sanitizedSvg: string): void {
  if (!sanitizedSvg) return;
  if (thumbCache.has(signature)) thumbCache.delete(signature);
  thumbCache.set(signature, sanitizedSvg);
  if (thumbCache.size > THUMB_CACHE_MAX) {
    const oldest = thumbCache.keys().next().value;
    if (oldest !== undefined) thumbCache.delete(oldest);
  }
}

/** Clears the thumbnail LRU cache (primarily for tests). */
export function clearThumbnailCache(): void {
  thumbCache.clear();
}
