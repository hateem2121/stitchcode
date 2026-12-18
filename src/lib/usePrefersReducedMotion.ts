import { useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

let lastEventMatches: boolean | null = null;

function getPrefersReducedMotion(): boolean {
  if (lastEventMatches !== null) {
    return lastEventMatches;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  const onChange = (event: MediaQueryListEvent) => {
    lastEventMatches = event.matches;
    onStoreChange();
  };

  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => {
      lastEventMatches = null;
      mql.removeEventListener("change", onChange);
    };
  }
  if (typeof mql.addListener === "function") {
    mql.addListener(onChange);
    return () => {
      lastEventMatches = null;
      mql.removeListener(onChange);
    };
  }
  return () => {};
}

/**
 * SSR- and hydration-safe hook that subscribes to the OS
 * `prefers-reduced-motion: reduce` media query so animations and pointer
 * effects react immediately when the user toggles it.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, getPrefersReducedMotion, () => false);
}
