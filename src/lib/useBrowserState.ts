import { useSyncExternalStore } from "react";

function subscribeNoop(): () => void {
  return () => {};
}

function getCanShareSnapshot(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

/**
 * SSR- and hydration-safe check for Web Share API availability.
 */
export function useCanShare(): boolean {
  return useSyncExternalStore(subscribeNoop, getCanShareSnapshot, () => false);
}

const FINE_POINTER_QUERY = "(pointer: fine)";

function subscribeFinePointer(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mql = window.matchMedia(FINE_POINTER_QUERY);
  mql.addEventListener("change", onStoreChange);
  return () => mql.removeEventListener("change", onStoreChange);
}

function getFinePointerSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(FINE_POINTER_QUERY).matches;
}

/**
 * SSR- and hydration-safe hook for `(pointer: fine)` media query.
 */
export function useFinePointer(): boolean {
  return useSyncExternalStore(
    subscribeFinePointer,
    getFinePointerSnapshot,
    () => false,
  );
}
