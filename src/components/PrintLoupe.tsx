import { memo, useCallback, useEffect, useMemo, useRef } from "react";

const LOUPE_ZOOM = 3.2;
const LOUPE_HALF = 66; /* half of the 132px circular loupe frame */
const LOUPE_IMG_BASE_PX = 960; /* 300px preview * 3.2 zoom — crisp vector base */

export interface PrintLoupeProps {
  printed: string;
  substrateColor: string;
  previewKey: string;
  ariaLabel: string;
  loupeOn?: boolean;
  wrapperClassName?: string;
}

/**
 * Isolated print-shop magnifier overlay.
 *
 * Keeps all hover/drag geometry, animation frames, layout bounds, and DOM
 * mutations inside refs so pointer movement never triggers React re-renders in
 * PreviewPanel or PrintSheet. Renders a single cached SVG Blob <img> inside
 * the circular lens instead of duplicating the inline SVG DOM.
 */
export const PrintLoupe = memo(function PrintLoupe({
  printed,
  substrateColor,
  previewKey,
  ariaLabel,
  loupeOn = false,
  wrapperClassName = "relative w-full max-w-[300px]",
}: PrintLoupeProps) {
  const scopeRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const hintRef = useRef<HTMLSpanElement | null>(null);

  const rectRef = useRef<DOMRect | null>(null);
  const hoveredRef = useRef(false);
  const loupeOnRef = useRef(loupeOn);
  const pointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const rafRef = useRef(0);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  const finePointer = useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: fine)").matches,
    [],
  );

  const mountLens = finePointer || loupeOn;

  /* Convert sanitized SVG string into a cached Blob URL and revoke on change/unmount */
  useEffect(() => {
    const img = imgRef.current;
    if (!mountLens || !img) return;
    if (!printed || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      img.removeAttribute("src");
      return;
    }
    const blob = new Blob([printed], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    img.src = url;
    return () => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    };
  }, [mountLens, printed]);

  const flushLoupe = useCallback(() => {
    rafRef.current = 0;
    const locked = loupeOnRef.current;
    if (!hoveredRef.current && !locked) return;
    const lens = lensRef.current;
    if (!lens) return;

    const rect = rectRef.current;
    const hasRect = Boolean(rect && rect.width > 0 && rect.height > 0);
    if (!hasRect && !locked) return;

    const w = hasRect ? rect!.width : 240;
    const h = hasRect ? rect!.height : w;
    const pointer = pointerRef.current;
    const x =
      pointer && hasRect
        ? Math.max(0, Math.min(w, pointer.clientX - rect!.left))
        : w / 2;
    const y =
      pointer && hasRect
        ? Math.max(0, Math.min(h, pointer.clientY - rect!.top))
        : h / 2;

    lens.style.transform = `translate3d(${x - LOUPE_HALF}px, ${y - LOUPE_HALF}px, 0)`;
    lens.style.opacity = "1";

    const img = imgRef.current;
    if (img) {
      const scale = w > 0 ? (w * LOUPE_ZOOM) / LOUPE_IMG_BASE_PX : 1;
      img.style.transform = `translate3d(${LOUPE_HALF - x * LOUPE_ZOOM}px, ${LOUPE_HALF - y * LOUPE_ZOOM}px, 0) scale(${scale})`;
    }

    if (hintRef.current && !locked) {
      hintRef.current.style.opacity = "0";
    }
  }, []);

  const scheduleFlush = useCallback(() => {
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(flushLoupe);
    }
  }, [flushLoupe]);

  const detachHoverListeners = useCallback(() => {
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
  }, []);

  const attachHoverListeners = useCallback(
    (target: HTMLDivElement) => {
      if (cleanupListenersRef.current) return;

      const refreshBounds = () => {
        if ((!hoveredRef.current && !loupeOnRef.current) || !scopeRef.current) return;
        rectRef.current = scopeRef.current.getBoundingClientRect();
        if (pointerRef.current || loupeOnRef.current) {
          scheduleFlush();
        }
      };

      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        ro = new ResizeObserver((entries) => {
          if ((!hoveredRef.current && !loupeOnRef.current) || !scopeRef.current) return;
          const entry = entries[0];
          if (
            entry &&
            rectRef.current &&
            Math.abs(entry.contentRect.width - rectRef.current.width) < 0.5 &&
            Math.abs(entry.contentRect.height - rectRef.current.height) < 0.5
          ) {
            return;
          }
          refreshBounds();
        });
        ro.observe(target);
      }

      window.addEventListener("scroll", refreshBounds, { passive: true, capture: true });
      window.addEventListener("resize", refreshBounds, { passive: true });

      cleanupListenersRef.current = () => {
        ro?.disconnect();
        window.removeEventListener("scroll", refreshBounds, true);
        window.removeEventListener("resize", refreshBounds);
      };
    },
    [scheduleFlush],
  );

  /* Sync touch-friendly Magnify toggle state and center the loupe when enabled */
  useEffect(() => {
    loupeOnRef.current = loupeOn;
    if (loupeOn) {
      const scope = scopeRef.current;
      if (scope) {
        rectRef.current = scope.getBoundingClientRect();
        attachHoverListeners(scope);
      }
      pointerRef.current = null;
      flushLoupe();
      return;
    }
    if (!hoveredRef.current) {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      detachHoverListeners();
      rectRef.current = null;
      pointerRef.current = null;
      if (lensRef.current) {
        lensRef.current.style.opacity = "0";
      }
      if (hintRef.current) {
        hintRef.current.style.opacity = "1";
      }
    }
  }, [loupeOn, previewKey, attachHoverListeners, detachHoverListeners, flushLoupe]);

  /* Clean up listeners and cached bounds when previewKey remounts the QR node or on unmount */
  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      detachHoverListeners();
      rectRef.current = null;
      hoveredRef.current = false;
      pointerRef.current = null;
    };
  }, [previewKey, detachHoverListeners]);

  const isMouseHover = (pointerType: string | undefined) =>
    finePointer && (!pointerType || pointerType === "mouse");

  const onPointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn && !isMouseHover(e.pointerType)) return;
    hoveredRef.current = true;
    rectRef.current = e.currentTarget.getBoundingClientRect();
    attachHoverListeners(e.currentTarget);
    pointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    scheduleFlush();
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn) return;
    if (!rectRef.current) {
      rectRef.current = e.currentTarget.getBoundingClientRect();
      attachHoverListeners(e.currentTarget);
    }
    pointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    scheduleFlush();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loupeOn && !isMouseHover(e.pointerType)) return;
    hoveredRef.current = true;
    if (!rectRef.current) {
      rectRef.current = e.currentTarget.getBoundingClientRect();
      attachHoverListeners(e.currentTarget);
    }
    pointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    scheduleFlush();
  };

  const onPointerLeave = () => {
    hoveredRef.current = false;
    if (loupeOn) return;
    pointerRef.current = null;
    rectRef.current = null;
    detachHoverListeners();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (lensRef.current) {
      lensRef.current.style.opacity = "0";
    }
    if (hintRef.current) {
      hintRef.current.style.opacity = "1";
    }
  };

  return (
    <div className={wrapperClassName}>
      <div
        key={previewKey}
        ref={scopeRef}
        role="img"
        aria-label={ariaLabel}
        className={`qr-pop qr-live ${loupeOn ? "touch-none cursor-crosshair" : ""}`}
        dangerouslySetInnerHTML={{ __html: printed }}
        onPointerEnter={onPointerEnter}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      />
      {mountLens && (
        <div
          ref={lensRef}
          data-testid="qr-loupe-lens"
          className="pointer-events-none absolute left-0 top-0 z-20 h-[132px] w-[132px] overflow-hidden rounded-full border-[1.5px] border-ink shadow-brutal"
          style={{ background: substrateColor, opacity: 0, willChange: "transform, opacity" }}
          aria-hidden="true"
        >
          <img
            ref={imgRef}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-0 top-0 max-w-none select-none"
            style={{
              width: LOUPE_IMG_BASE_PX,
              height: LOUPE_IMG_BASE_PX,
              transformOrigin: "0 0",
              willChange: "transform",
            }}
          />
          <span className="absolute left-1/2 top-1/2 h-[15px] w-[1.5px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
          <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[15px] -translate-x-1/2 -translate-y-1/2 bg-accent2" />
        </div>
      )}
      {loupeOn ? (
        <span className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8.5px] font-bold uppercase tracking-[0.14em] text-ink-muted">
          tap or drag to move
        </span>
      ) : (
        finePointer && (
          <span
            ref={hintRef}
            className="pointer-events-none absolute -bottom-1 right-0 z-[2] font-mono text-[8.5px] font-bold uppercase tracking-[0.14em] text-ink-muted"
          >
            hover to magnify
          </span>
        )
      )}
    </div>
  );
});
