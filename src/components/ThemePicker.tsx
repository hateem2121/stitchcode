import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { motion } from "motion/react";
import { ChevronDown, Shuffle } from "lucide-react";
import { THEMES, type ThemeId } from "../lib/themes";
import { Tip } from "./ui";
import { usePrefersReducedMotion } from "../lib/usePrefersReducedMotion";

interface ThemePickerProps {
  theme: ThemeId;
  onTheme: (t: ThemeId) => void;
}

export function ThemePicker({ theme, onTheme }: ThemePickerProps) {
  const reduced = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const initialFocusModeRef = useRef<"active" | "first" | "last">("active");

  const activeTheme = THEMES.find((t) => t.id === theme) ?? THEMES[0];
  const totalItems = THEMES.length + 1; // 6 themes + Surprise me

  const pickRandomTheme = () => {
    const others = THEMES.filter((t) => t.id !== theme);
    onTheme(others[Math.floor(Math.random() * others.length)].id);
  };

  const closeAndRestoreFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;

    const focusTarget = () => {
      const mode = initialFocusModeRef.current;
      let index = 0;
      if (mode === "last") {
        index = totalItems - 1;
      } else if (mode === "active") {
        const activeIdx = THEMES.findIndex((t) => t.id === theme);
        index = activeIdx >= 0 ? activeIdx : 0;
      }
      itemRefs.current[index]?.focus();
    };

    const raf = requestAnimationFrame(focusTarget);

    const onClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && containerRef.current && !containerRef.current.contains(target)) {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("click", onClickOutside);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, theme, totalItems]);

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      initialFocusModeRef.current = "first";
      setOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      initialFocusModeRef.current = "last";
      setOpen(true);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => el !== null);
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = currentIndex <= 0 ? items.length - 1 : currentIndex - 1;
      items[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeAndRestoreFocus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <>
      {/* Compact theme trigger + anchored popover below xl (1280px) */}
      <div ref={containerRef} className="relative xl:hidden">
        <motion.button
          ref={triggerRef}
          type="button"
          aria-label={`Color theme: ${activeTheme.name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={popoverId}
          onClick={() => {
            initialFocusModeRef.current = "active";
            setOpen((prev) => !prev);
          }}
          onKeyDown={handleTriggerKeyDown}
          whileHover={reduced ? undefined : { scale: 1.04 }}
          whileTap={reduced ? undefined : { scale: 0.96 }}
          transition={{ type: "spring", stiffness: 500, damping: 24 }}
          className="-my-1 inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-2 shadow-brutal-sm transition-colors hover:bg-surface2/60 sm:-my-0.5"
        >
          <span
            aria-hidden="true"
            className="relative h-5 w-5 shrink-0 overflow-hidden rounded-full border-[1.5px] border-ink"
            style={{
              background: `linear-gradient(135deg, ${activeTheme.bg} 0 50%, ${activeTheme.accent} 50% 100%)`,
            }}
          />
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={`shrink-0 text-ink transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </motion.button>

        {open && (
          <div
            id={popoverId}
            role="menu"
            aria-label="Theme options"
            onKeyDown={handleMenuKeyDown}
            className="absolute right-0 top-[calc(100%+10px)] z-50 w-[min(224px,calc(100vw-24px))] rounded-[14px] border-[1.5px] border-ink bg-surface p-1.5 shadow-brutal"
          >
            <div className="space-y-1">
              {THEMES.map((t, index) => {
                const isSelected = theme === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      itemRefs.current[index] = el;
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    onClick={() => {
                      onTheme(t.id);
                      closeAndRestoreFocus();
                    }}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] border-[1.5px] px-2 py-1.5 text-left transition-colors ${
                      isSelected
                        ? "border-accent bg-bg text-ink"
                        : "border-transparent text-ink-dim hover:bg-surface2/70 hover:text-ink"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`relative h-5 w-5 shrink-0 overflow-hidden rounded-full border-[1.5px] border-ink ${
                        isSelected ? "ring-2 ring-accent ring-offset-1 ring-offset-surface" : ""
                      }`}
                      style={{
                        background: `linear-gradient(135deg, ${t.bg} 0 50%, ${t.accent} 50% 100%)`,
                      }}
                    >
                      {isSelected && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ background: t.ink }}
                          />
                        </span>
                      )}
                    </span>
                    <span
                      className={`truncate text-[12px] ${
                        isSelected ? "font-bold text-ink" : "font-semibold"
                      }`}
                    >
                      {t.name}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-1.5 border-t border-line-soft pt-1.5">
              <button
                ref={(el) => {
                  itemRefs.current[THEMES.length] = el;
                }}
                type="button"
                role="menuitem"
                onClick={() => {
                  pickRandomTheme();
                  closeAndRestoreFocus();
                }}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-2 py-1.5 text-[11.5px] font-semibold text-ink-dim transition-colors hover:bg-surface2/70 hover:text-ink"
              >
                <Shuffle size={13} aria-hidden="true" />
                <span>Surprise me</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Inline swatch strip at xl (1280px) and wider */}
      <div className="hidden items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface p-1 shadow-brutal-sm xl:flex">
        {THEMES.map((t) => (
          <Tip key={t.id} text={`${t.name} · ${t.tag}`}>
            <motion.button
              type="button"
              aria-label={`Switch to ${t.name} theme`}
              aria-pressed={theme === t.id}
              onClick={() => onTheme(t.id)}
              whileHover={reduced ? undefined : { scale: 1.12 }}
              whileTap={reduced ? undefined : { scale: 0.9 }}
              transition={{ type: "spring", stiffness: 500, damping: 24 }}
              className={`relative h-6 w-6 overflow-hidden rounded-full border-[1.5px] ${
                theme === t.id
                  ? "border-ink ring-2 ring-accent ring-offset-1 ring-offset-bg"
                  : "border-ink/40"
              }`}
              style={{
                background: `linear-gradient(135deg, ${t.bg} 0 50%, ${t.accent} 50% 100%)`,
              }}
            >
              {theme === t.id && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.ink }} />
                </span>
              )}
            </motion.button>
          </Tip>
        ))}
        <Tip text="Surprise me with a theme">
          <motion.button
            type="button"
            aria-label="Random theme"
            onClick={pickRandomTheme}
            whileHover={reduced ? undefined : { scale: 1.12, rotate: 12 }}
            whileTap={reduced ? undefined : { scale: 0.9, rotate: -12 }}
            transition={{ type: "spring", stiffness: 500, damping: 24 }}
            className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full border-[1.5px] border-ink/40 text-ink-dim hover:border-ink hover:text-ink"
          >
            <Shuffle size={11} aria-hidden="true" />
          </motion.button>
        </Tip>
      </div>
    </>
  );
}
