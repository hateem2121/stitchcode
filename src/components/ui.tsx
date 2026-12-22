import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLInputTypeAttribute,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, type HTMLMotionProps } from "motion/react";
import { Select as RadixSelect, Tooltip as RadixTooltip } from "radix-ui";
import { Check, ChevronDown, Info, TriangleAlert, CircleCheck, X } from "lucide-react";
import { normalizeHexColor } from "../lib/qr";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */
type ToastKind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  msg: string;
}
const ToastCtx = createContext<(kind: ToastKind, msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback((kind: ToastKind, msg: string) => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, kind, msg }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx value={push}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 left-1/2 z-90 flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-full border-[1.5px] border-ink bg-ink px-4 py-2.5 text-[12.5px] font-bold text-bg shadow-brutal-accent"
            >
              {t.kind === "success" && <CircleCheck size={15} className="shrink-0 text-ok-inv" />}
              {t.kind === "error" && <TriangleAlert size={15} className="shrink-0 text-danger-inv" />}
              {t.kind === "info" && <Info size={15} className="shrink-0 text-info-inv" />}
              <span className="truncate">{t.msg}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx>
  );
}

/* ------------------------------------------------------------------ */
/* Scroll reveal                                                       */
/* ------------------------------------------------------------------ */
export function Reveal({
  children,
  className = "",
  stagger = false,
}: {
  children: ReactNode;
  className?: string;
  stagger?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const revealNow = () => {
      el.classList.remove("reveal-pending");
    };

    if (
      reduced ||
      typeof IntersectionObserver !== "function" ||
      el.classList.contains("is-in")
    ) {
      revealNow();
      return;
    }

    const viewportHeight =
      window.innerHeight || document.documentElement.clientHeight || 0;
    const rect = el.getBoundingClientRect();
    if (viewportHeight <= 0 || rect.top < viewportHeight) {
      revealNow();
      return;
    }

    el.classList.add("reveal-pending");
    let settled = false;

    const finish = (animate: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      io.disconnect();
      el.classList.remove("reveal-pending");
      if (animate) {
        el.classList.add("is-in");
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          finish(true);
        }
      },
      { threshold: 0.14 },
    );

    const fallbackTimer = window.setTimeout(() => {
      finish(false);
    }, 1500);

    io.observe(el);
    return () => {
      window.clearTimeout(fallbackTimer);
      io.disconnect();
      el.classList.remove("reveal-pending");
    };
  }, [reduced]);

  return (
    <div
      ref={ref}
      className={`${stagger ? "stagger" : "reveal"} ${className}`}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pill button — chunky, tactile, spring physics                       */
/* ------------------------------------------------------------------ */
export function Pill({
  children,
  ref,
  variant = "primary",
  className = "",
  disabled,
  type = "button",
  ...rest
}: {
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
  variant?: "primary" | "dark" | "ghost";
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
} & Omit<
  HTMLMotionProps<"button">,
  "children" | "className" | "disabled" | "ref" | "type"
>) {
  const reduced = usePrefersReducedMotion();
  const base =
    "inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[13px] font-extrabold uppercase tracking-[0.08em] border-[1.5px] border-ink transition-colors select-none";
  const variants = {
    primary: "bg-accent text-accent-ink shadow-brutal",
    dark: "bg-ink text-bg shadow-brutal-accent",
    ghost: "bg-surface text-ink shadow-brutal-sm",
  }[variant];
  return (
    <motion.button
      {...rest}
      ref={ref}
      type={type}
      disabled={disabled}
      whileHover={disabled || reduced ? undefined : { scale: 1.03, y: -1 }}
      whileTap={disabled || reduced ? undefined : { scale: 0.96 }}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
      className={`${base} ${variants} ${
        disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer"
      } ${className}`}
    >
      {children}
    </motion.button>
  );
}

/* ------------------------------------------------------------------ */
/* Industrial card — asymmetric, top accent stripe                     */
/* ------------------------------------------------------------------ */
export function IndustrialCard({
  children,
  stripe = "var(--t-accent)",
  className = "",
  id,
  tabIndex,
  "aria-labelledby": ariaLabelledBy,
}: {
  children: ReactNode;
  stripe?: string;
  className?: string;
  id?: string;
  tabIndex?: number;
  "aria-labelledby"?: string;
}) {
  return (
    <section
      id={id}
      tabIndex={tabIndex}
      aria-labelledby={ariaLabelledBy}
      className={`relative overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-surface shadow-brutal-sm ${className}`}
    >
      {/* top accent stripe with geometric cue */}
      <div className="flex h-[7px] w-full shrink-0 items-stretch" style={{ background: stripe }}>
        <div className="h-full w-10 bg-ink/85" />
        <div className="ml-1 h-full w-2.5 bg-ink/40" />
        <div className="ml-1 h-full w-1.5 bg-ink/25" />
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Monospace telemetry badge  [ ✓ LABEL ]                              */
/* ------------------------------------------------------------------ */
export function Tele({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: "ok" | "warn" | "danger" | "neutral" | "accent";
  className?: string;
}) {
  const tones = {
    ok: "border-ok/50 text-ok",
    warn: "border-warn/50 text-warn",
    danger: "border-danger/50 text-danger",
    accent: "border-accent/60 text-ink bg-accent/15",
    neutral: "border-line text-ink-dim",
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[5px] border px-2 py-[3px] font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${tones} ${className}`}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Decode title — glyphs resolve into the real text when scrolled in   */
/* ------------------------------------------------------------------ */
const DECODE_GLYPHS = "█▓▒░▚▞▟#*+x=";
const scramble = (s: string) =>
  s
    .split("")
    .map((ch, i) => (ch === " " ? " " : DECODE_GLYPHS[(i * 7 + 3) % DECODE_GLYPHS.length]))
    .join("");

export function Decode({
  text,
  delay = 0,
  className = "",
}: {
  text: string;
  delay?: number;
  className?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const clearOverlay = () => {
      delete el.dataset.decode;
    };

    if (reduced || typeof IntersectionObserver !== "function") {
      clearOverlay();
      return;
    }

    let raf = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        el.dataset.decode = scramble(text);
        const start = performance.now() + delay;
        const tick = (now: number) => {
          const t = Math.max(0, now - start);
          const settled = Math.floor(t / 42);
          if (settled >= text.length) {
            clearOverlay();
            return;
          }
          let s = "";
          const phase = Math.floor(t / 50) * 3;
          for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            s += ch === " " ? " " : i < settled ? ch : DECODE_GLYPHS[(i * 7 + phase) % DECODE_GLYPHS.length];
          }
          el.dataset.decode = s;
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.5 },
    );
    io.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      clearOverlay();
    };
  }, [text, delay, reduced]);

  return (
    <span ref={ref} className={`decode-text${className ? ` ${className}` : ""}`}>
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control                                                   */
/* ------------------------------------------------------------------ */
type SegLabelProps =
  | { "aria-label": string; "aria-labelledby"?: string }
  | { "aria-label"?: string; "aria-labelledby": string };

export function Seg<T extends string>({
  options,
  value,
  onChange,
  className = "",
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: {
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  value: T;
  onChange: (v: T) => void;
  className?: string;
} & SegLabelProps) {
  const gid = useId();
  const btns = useRef<Array<HTMLButtonElement | null>>([]);

  /* WAI-ARIA radio pattern: roving focus + arrow-key cycling */
  const onKey = (e: React.KeyboardEvent) => {
    const idx = options.findIndex((o) => o.value === value);
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next >= 0) {
      e.preventDefault();
      onChange(options[next].value);
      btns.current[next]?.focus();
    }
  };

  const compactWrap = options.length > 3;

  return (
    <div
      className={`flex w-full max-w-full flex-wrap items-stretch gap-0.5 border-[1.5px] border-ink bg-surface2 p-1 sm:flex-nowrap sm:gap-0 sm:rounded-full ${
        compactWrap ? "rounded-[18px]" : "rounded-[20px]"
      } ${className}`}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      onKeyDown={onKey}
    >
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              btns.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`relative min-w-0 rounded-full py-1.5 font-extrabold uppercase leading-tight tracking-[0.04em] transition-colors sm:flex-1 sm:px-2 sm:text-[11.5px] sm:tracking-[0.05em] ${
              compactWrap
                ? "flex-auto px-2 text-[10.5px]"
                : "flex-1 px-2 text-[11px]"
            } ${
              active ? "text-bg" : "text-ink-dim hover:text-ink"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`seg-pill-${gid}`}
                className="absolute inset-0 rounded-full bg-ink"
                transition={{ type: "spring", stiffness: 500, damping: 32 }}
              />
            )}
            <span className="relative z-10 flex items-center justify-center gap-1 text-center">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Slider row                                                          */
/* ------------------------------------------------------------------ */
export function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  tip,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  tip?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
          {label}
          {tip && <Tip text={tip} label={label} />}
        </span>
        <span className="rounded-[5px] border border-line bg-surface2 px-1.5 py-[1px] font-mono text-[11px] font-bold text-ink">
          {format ? format(value) : value}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="qr-slider h-7 w-full cursor-pointer appearance-none rounded-full bg-transparent"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Colour field                                                        */
/* ------------------------------------------------------------------ */
export function ColorField({
  label,
  value,
  onChange,
  headerRight,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  headerRight?: ReactNode;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value);
  // Mirror external value changes during render (no effect round-trip).
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setText(value);
  }
  return (
    <div className={disabled ? "opacity-45" : undefined}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="block text-[12px] font-bold text-ink-dim">{label}</span>
        {headerRight}
      </div>
      <div className="flex min-h-[44px] items-center gap-2 rounded-full border-[1.5px] border-ink bg-surface px-2 py-1 focus-within:shadow-brutal-sm has-focus-visible:outline-2 has-focus-visible:outline-ink has-focus-visible:outline-offset-2">
        <label
          className={`relative h-7 w-9 shrink-0 overflow-hidden rounded-full border border-ink has-focus-visible:outline-2 has-focus-visible:outline-ink has-focus-visible:outline-offset-2 ${
            disabled ? "cursor-not-allowed" : "cursor-pointer"
          }`}
          style={{ background: value }}
        >
          <input
            type="color"
            value={normalizeHexColor(value) ?? "#000000"}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className={`absolute inset-0 h-full w-full opacity-0 ${
              disabled ? "cursor-not-allowed" : "cursor-pointer"
            }`}
            aria-label={`${label} colour picker`}
          />
        </label>
        <input
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const normalized = normalizeHexColor(e.target.value);
            if (normalized) {
              /* canonicalise to #rrggbb so SVG fill / canvas fillStyle stay valid */
              onChange(normalized);
            }
          }}
          onBlur={() => setText(value)}
          disabled={disabled}
          spellCheck={false}
          aria-label={`${label} hex value`}
          placeholder="#1c1c1a"
          className={`min-h-[34px] w-full rounded-full bg-transparent px-1 py-1 font-mono text-[12.5px] font-bold uppercase text-ink${
            disabled ? " cursor-not-allowed" : ""
          }`}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Clamped numeric input with unit suffix                              */
/* ------------------------------------------------------------------ */
const CLAMPED_INPUT_STYLES = {
  md: {
    wrapper: "rounded-[10px] px-2.5 py-1",
    input: "w-14 text-[12.5px]",
    unit: "ml-1 text-[11px]",
  },
  sm: {
    wrapper: "rounded-[8px] px-1.5 py-0.5",
    input: "w-8 text-[11px]",
    unit: "ml-0.5 text-[10px]",
  },
} as const;

export function ClampedNumberInput({
  value,
  min,
  max,
  onCommit,
  unit,
  ariaLabel,
  id,
  size = "md",
  className,
}: {
  value: number;
  min: number;
  max: number;
  onCommit: (next: number) => void;
  unit: string;
  ariaLabel: string;
  id?: string;
  size?: "md" | "sm";
  className?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  // Mirror external value changes during render (no effect round-trip).
  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    setDraft(String(value));
  }

  const commit = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const next = Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : value;
    setDraft(String(next));
    onCommit(next);
  };

  const styles = CLAMPED_INPUT_STYLES[size];

  return (
    <div
      className={`${className ? `${className} ` : ""}inline-flex items-center border-[1.5px] border-ink bg-surface shadow-brutal-sm focus-within:outline-2 focus-within:outline-ink focus-within:outline-offset-2 ${styles.wrapper}`}
    >
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={draft}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = parseInt(raw, 10);
          if (Number.isFinite(parsed)) {
            if (parsed >= min && parsed <= max) {
              onCommit(parsed);
            } else if (parsed > max) {
              onCommit(max);
            }
          }
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(draft);
        }}
        aria-label={ariaLabel}
        className={`bg-transparent p-0 text-right font-mono font-bold text-ink focus:outline-hidden ${styles.input}`}
      />
      <span className={`font-mono font-bold text-ink-muted ${styles.unit}`}>{unit}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2×2 spec grid cell                                                  */
/* ------------------------------------------------------------------ */
export function SpecCell({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "ok" | "warn" | "danger" | "neutral";
}) {
  const valueTone = {
    ok: "text-ok",
    warn: "text-warn",
    danger: "text-danger",
    neutral: "text-ink",
  }[tone];
  return (
    <div className="flex flex-col gap-1 rounded-[10px] border border-line bg-surface2/70 px-3 py-2.5">
      <span className="font-mono text-micro font-bold uppercase tracking-[0.14em] text-ink-muted">
        {label}
      </span>
      <span className={`font-mono text-[14px] font-bold leading-tight ${valueTone}`}>{value}</span>
      {hint && <span className="text-[10.5px] font-medium leading-snug text-ink-muted">{hint}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Accessible help popover / tooltip                                   */
/* ------------------------------------------------------------------ */
function HelpPopover({ text, label }: { text: string; label?: string }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; placement: "bottom" | "top" }>({
    top: 0,
    left: 0,
    placement: "bottom",
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const popoverId = useId();
  const open = pinned || hovered;

  const clearCloseTimer = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.visualViewport?.width ?? window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const popWidth = Math.min(264, vw - 24);
    const spaceBelow = vh - rect.bottom;
    const placement: "bottom" | "top" = spaceBelow < 150 && rect.top > spaceBelow ? "top" : "bottom";
    const rawLeft = rect.left + rect.width / 2 - popWidth / 2;
    const left = Math.max(12, Math.min(rawLeft, vw - popWidth - 12));
    const top = placement === "bottom" ? rect.bottom + 8 : rect.top - 8;
    setPos({ top, left, placement });
  }, []);

  const close = useCallback(
    (returnFocus = false) => {
      clearCloseTimer();
      setPinned(false);
      setHovered(false);
      if (returnFocus) {
        triggerRef.current?.focus();
      }
    },
    [clearCloseTimer],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        close(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", updatePos, true);
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", updatePos, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [open, close, updatePos]);

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const onTriggerPointerEnter = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse") return;
    clearCloseTimer();
    updatePos();
    setHovered(true);
  };

  const onTriggerPointerLeave = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType !== "mouse") return;
    clearCloseTimer();
    closeTimer.current = window.setTimeout(() => setHovered(false), 150);
  };

  const onTriggerClick = () => {
    clearCloseTimer();
    if (pinned) {
      setPinned(false);
      setHovered(false);
    } else {
      updatePos();
      setPinned(true);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={label ? `More information about ${label}` : "More information"}
        onClick={onTriggerClick}
        onPointerEnter={onTriggerPointerEnter}
        onPointerLeave={onTriggerPointerLeave}
        className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] transition-colors ${
          open
            ? "border-ink bg-ink text-bg"
            : "border-ink/40 bg-surface text-ink-dim hover:border-ink hover:bg-ink hover:text-bg"
        }`}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            id={popoverId}
            role="region"
            aria-label={label ? `${label} help` : "Help information"}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") clearCloseTimer();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") {
                clearCloseTimer();
                closeTimer.current = window.setTimeout(() => setHovered(false), 150);
              }
            }}
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: "min(264px, calc(100vw - 24px))",
              transform: pos.placement === "top" ? "translateY(-100%)" : undefined,
            }}
            className="z-80 rounded-[10px] border-[1.5px] border-ink bg-ink py-2.5 pl-3 pr-9 text-[11.5px] font-semibold leading-snug text-bg shadow-brutal-accent"
          >
            <p>{text}</p>
            <button
              type="button"
              aria-label="Close help"
              onClick={() => close(true)}
              className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-bg/80 transition-colors hover:bg-bg/15 hover:text-bg"
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

export function Tip({
  text,
  children,
  label,
}: {
  text: string;
  children?: ReactNode;
  label?: string;
}) {
  if (!children) {
    return <HelpPopover text={text} label={label} />;
  }
  return (
    <RadixTooltip.Provider delayDuration={120}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            sideOffset={6}
            className="z-80 max-w-[240px] rounded-[8px] border-[1.5px] border-ink bg-ink px-3 py-2 text-[11.5px] font-semibold leading-snug text-bg shadow-brutal-accent"
          >
            {text}
            <RadixTooltip.Arrow className="fill-ink" />
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Text input & textarea                                               */
/* ------------------------------------------------------------------ */
interface SharedFieldProps {
  label: string;
  error?: string;
  errorAction?: { label: string; onClick: () => void };
  tip?: string;
  helper?: string;
  required?: boolean;
  disabled?: boolean;
}

interface FieldControlBindings {
  id: string;
  hasError: boolean;
  ariaProps: {
    "aria-required"?: true;
    "aria-invalid"?: "true";
    "aria-describedby"?: string;
  };
}

function fieldControlClassName(hasError: boolean, variantClasses: string): string {
  return `w-full border-[1.5px] bg-surface px-4 text-[13px] font-semibold text-ink placeholder:text-ink-muted/60 shadow-brutal-sm transition-shadow focus:shadow-brutal ${variantClasses} ${
    hasError ? "border-danger focus:ring-2 focus:ring-danger/25" : "border-ink"
  }`;
}

function FieldShell({
  label,
  error,
  errorAction,
  tip,
  helper,
  required,
  disabled,
  children,
}: SharedFieldProps & {
  children: (control: FieldControlBindings) => ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;
  const hasError = Boolean(error) && !disabled;
  const describedBy = hasError ? errorId : helper ? helperId : undefined;

  return (
    <div className={disabled ? "opacity-45" : ""}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <label htmlFor={id} className="text-[12px] font-bold text-ink-dim">
          {label}
          {required && (
            <span aria-hidden="true" className="text-danger">
              {" "}
              *
            </span>
          )}
        </label>
        {tip && <Tip text={tip} label={label} />}
      </div>
      {children({
        id,
        hasError,
        ariaProps: {
          "aria-required": required || undefined,
          "aria-invalid": hasError ? "true" : undefined,
          "aria-describedby": describedBy,
        },
      })}
      {hasError ? (
        errorAction ? (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
            <p id={errorId} role="alert" className="text-[11.5px] font-bold leading-snug text-danger">
              {error}
            </p>
            <button
              type="button"
              onClick={errorAction.onClick}
              className="inline-flex max-w-full cursor-pointer items-center rounded-full border-[1.5px] border-ink bg-ink px-2.5 py-1 text-left font-mono text-[10.5px] font-bold break-all text-bg shadow-brutal-sm transition-colors hover:bg-ink/90 active:scale-95"
            >
              {errorAction.label}
            </button>
          </div>
        ) : (
          <p id={errorId} role="alert" className="mt-1.5 px-1 text-[11.5px] font-bold text-danger">
            {error}
          </p>
        )
      ) : (
        helper && (
          <p id={helperId} className="mt-1.5 px-1 text-[11.5px] font-medium text-ink-muted">
            {helper}
          </p>
        )
      )}
    </div>
  );
}

export function TextInput({
  label,
  type = "text",
  value,
  onChange,
  onBlur,
  error,
  errorAction,
  placeholder,
  tip,
  helper,
  required,
  disabled,
}: SharedFieldProps & {
  type?: HTMLInputTypeAttribute;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
}) {
  return (
    <FieldShell
      label={label}
      error={error}
      errorAction={errorAction}
      tip={tip}
      helper={helper}
      required={required}
      disabled={disabled}
    >
      {({ id, hasError, ariaProps }) => (
        <input
          id={id}
          type={type}
          value={value}
          disabled={disabled}
          {...ariaProps}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          className={fieldControlClassName(hasError, "rounded-full py-2")}
        />
      )}
    </FieldShell>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  onBlur,
  error,
  errorAction,
  placeholder,
  tip,
  helper,
  required,
  disabled,
  rows = 4,
}: SharedFieldProps & {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <FieldShell
      label={label}
      error={error}
      errorAction={errorAction}
      tip={tip}
      helper={helper}
      required={required}
      disabled={disabled}
    >
      {({ id, hasError, ariaProps }) => (
        <textarea
          id={id}
          value={value}
          disabled={disabled}
          {...ariaProps}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          rows={rows}
          className={fieldControlClassName(hasError, "resize-none rounded-[12px] py-2.5 leading-relaxed")}
        />
      )}
    </FieldShell>
  );
}

/* ------------------------------------------------------------------ */
/* Radix select                                                        */
/* ------------------------------------------------------------------ */
export function SelectField<T extends string>({
  label,
  value,
  onChange,
  options,
  tip,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: string }>;
  tip?: string;
}) {
  return (
    <div>
      <span className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
        {label}
        {tip && <Tip text={tip} label={label} />}
      </span>
      <RadixSelect.Root value={value} onValueChange={(v) => onChange(v as T)}>
        <RadixSelect.Trigger aria-label={label} className="flex w-full items-center justify-between gap-2 rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-2 text-[12.5px] font-bold text-ink shadow-brutal-sm transition-shadow hover:shadow-brutal data-[state=open]:shadow-brutal">
          <RadixSelect.Value />
          <RadixSelect.Icon>
            <ChevronDown size={14} className="text-ink-dim" />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <RadixSelect.Portal>
          <RadixSelect.Content
            position="popper"
            sideOffset={6}
            className="z-85 min-w-(--radix-select-trigger-width) overflow-hidden rounded-[12px] border-[1.5px] border-ink bg-surface shadow-brutal"
          >
            <RadixSelect.Viewport className="p-1.5">
              {options.map((o) => (
                <RadixSelect.Item
                  key={o.value}
                  value={o.value}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-full px-3 py-2 text-[12.5px] font-bold text-ink-dim outline-hidden data-[highlighted]:bg-accent data-[highlighted]:text-accent-ink data-[state=checked]:text-ink"
                >
                  <RadixSelect.ItemText>{o.label}</RadixSelect.ItemText>
                  <RadixSelect.ItemIndicator>
                    <Check size={13} />
                  </RadixSelect.ItemIndicator>
                </RadixSelect.Item>
              ))}
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pass / fail chip for scan report                                    */
/* ------------------------------------------------------------------ */
export function PassFail({ pass, children }: { pass: boolean; children: ReactNode }) {
  return (
    <span
      className={`inline-flex w-[52px] shrink-0 items-center justify-center rounded-full border px-1.5 py-[2px] font-mono text-micro font-bold uppercase tracking-[0.1em] ${
        pass ? "border-ok/50 bg-ok/10 text-ok" : "border-danger/50 bg-danger/10 text-danger"
      }`}
    >
      {children}
    </span>
  );
}
