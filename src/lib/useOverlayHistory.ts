import { useEffect, useRef } from "react";

/**
 * Coordinates an open full-screen overlay (PrintSheet, PrintVerifierModal) with
 * the browser Back button and hash navigation so pressing Back cleanly dismisses
 * the overlay instead of leaving it stuck open over a changed URL.
 */
export function useOverlayHistory(open: boolean, onClose: () => void, overlayId: string): void {
  const pushedRef = useRef(false);
  const closedByPopRef = useRef(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!open) {
      if (pushedRef.current && !closedByPopRef.current) {
        pushedRef.current = false;
        const state = window.history.state as { stitchOverlay?: string } | null;
        if (state?.stitchOverlay === overlayId) {
          try {
            window.history.back();
          } catch {
            /* ignore restricted history contexts */
          }
        }
      }
      closedByPopRef.current = false;
      return;
    }

    closedByPopRef.current = false;
    try {
      const currentState =
        window.history.state && typeof window.history.state === "object"
          ? (window.history.state as Record<string, unknown>)
          : {};
      if (currentState.stitchOverlay !== overlayId) {
        window.history.pushState({ ...currentState, stitchOverlay: overlayId }, "", window.location.href);
        pushedRef.current = true;
      }
    } catch {
      pushedRef.current = false;
    }

    const onPopOrHash = () => {
      closedByPopRef.current = true;
      pushedRef.current = false;
      onCloseRef.current();
    };

    window.addEventListener("popstate", onPopOrHash);
    window.addEventListener("hashchange", onPopOrHash);
    return () => {
      window.removeEventListener("popstate", onPopOrHash);
      window.removeEventListener("hashchange", onPopOrHash);
    };
  }, [open, overlayId]);
}
