import { useId, useRef, useState, type ReactNode } from "react";
import { ArrowDownUp, Check, Upload, Trash2, TriangleAlert, Palette, Sparkles } from "lucide-react";
import type { ECLevel, DotStyle, EyeFrameStyle, EyeBallStyle, LogoEdge, FrameStyle } from "../lib/qr";
import { contrastRatio, EC_INFO, INLAY_AREA_SAFE, INLAY_AREA_WARN, resolveFrameColors } from "../lib/qr";
import { WORST_BLOCK_BUDGET_PCT, type InlaySafety } from "../lib/qrSafety";
import { sanitizePdfText } from "../lib/pdf";
import {
  clampExportPx,
  MAX_EXPORT_PX,
  MIN_EXPORT_PX,
  type StyleState,
} from "../lib/style";
import { CTA_PRESETS } from "../lib/capabilities";
import { SAMPLE_LOGO_URL } from "../lib/sample";
import { ClampedNumberInput, ColorField, IndustrialCard, Pill, Seg, SelectField, SliderRow, Tele, Tip, useToast } from "./ui";

export { CTA_PRESETS };

const EXPORT_PX_PRESETS = [256, 512, 1024, 2048, 4096] as const;

const PRESETS: Array<{ name: string; fg: string; bg: string }> = [
  { name: "Classic black", fg: "#1c1c1a", bg: "#ffffff" },
  { name: "Hot red", fg: "#c22e12", bg: "#fff6f0" },
  { name: "Deep blue", fg: "#16336f", bg: "#eef2fb" },
  { name: "Forest green", fg: "#132a22", bg: "#eaf6ee" },
  { name: "Chocolate", fg: "#3e2417", bg: "#f7e9d7" },
  { name: "Cool grey", fg: "#1f2937", bg: "#f6f7f8" },
  { name: "Honey", fg: "#7a4a00", bg: "#ffe9b8" },
  { name: "Ocean", fg: "#073042", bg: "#dff3f2" },
];

const FRAME_TO_BALL: Record<EyeFrameStyle, EyeBallStyle> = {
  square: "square",
  rounded: "rounded",
  "extra-rounded": "rounded",
  leaf: "leaf",
  circle: "dot",
};

const BALL_TO_FRAME: Record<EyeBallStyle, EyeFrameStyle> = {
  square: "square",
  rounded: "rounded",
  dot: "circle",
  diamond: "square",
  leaf: "leaf",
};

const DOT_SHAPE_OPTIONS: Array<{ value: DotStyle; label: string; icon: ReactNode }> = [
  {
    value: "square",
    label: "Square",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="4" y="4" width="7" height="7" />
        <rect x="13" y="4" width="7" height="7" />
        <rect x="4" y="13" width="7" height="7" />
        <rect x="13" y="13" width="7" height="7" />
      </svg>
    ),
  },
  {
    value: "rounded",
    label: "Rounded",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="4" y="4" width="7" height="7" rx="2" />
        <rect x="13" y="4" width="7" height="7" rx="2" />
        <rect x="4" y="13" width="7" height="7" rx="2" />
        <rect x="13" y="13" width="7" height="7" rx="2" />
      </svg>
    ),
  },
  {
    value: "dots",
    label: "Dots",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="7.5" cy="7.5" r="3.2" />
        <circle cx="16.5" cy="7.5" r="3.2" />
        <circle cx="7.5" cy="16.5" r="3.2" />
        <circle cx="16.5" cy="16.5" r="3.2" />
      </svg>
    ),
  },
  {
    value: "classy",
    label: "Classy",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M4 4h7v4a3 3 0 0 1-3 3H4V4z" />
        <path d="M13 4h4a3 3 0 0 1 3 3v4h-7V4z" />
        <path d="M4 13h7v7H7a3 3 0 0 1-3-3v-4z" />
        <path d="M13 13h7v4a3 3 0 0 1-3 3h-4v-7z" />
      </svg>
    ),
  },
  {
    value: "diamond",
    label: "Diamond",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <polygon points="7.5,4 11,7.5 7.5,11 4,7.5" />
        <polygon points="16.5,4 20,7.5 16.5,11 13,7.5" />
        <polygon points="7.5,13 11,16.5 7.5,20 4,16.5" />
        <polygon points="16.5,13 20,16.5 16.5,20 13,16.5" />
      </svg>
    ),
  },
  {
    value: "extra-rounded",
    label: "Extra rounded",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="4" y="4" width="7" height="7" rx="3.2" />
        <rect x="13" y="4" width="7" height="7" rx="3.2" />
        <rect x="4" y="13" width="7" height="7" rx="3.2" />
        <rect x="13" y="13" width="7" height="7" rx="3.2" />
      </svg>
    ),
  },
  {
    value: "bars",
    label: "Bars",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="4" y="5" width="16" height="3.5" rx="1.75" />
        <rect x="4" y="10.25" width="16" height="3.5" rx="1.75" />
        <rect x="4" y="15.5" width="16" height="3.5" rx="1.75" />
      </svg>
    ),
  },
];

const EYE_FRAME_OPTIONS: Array<{ value: EyeFrameStyle; label: string; icon: ReactNode }> = [
  {
    value: "square",
    label: "Square",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" />
      </svg>
    ),
  },
  {
    value: "rounded",
    label: "Rounded",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="3.5" />
      </svg>
    ),
  },
  {
    value: "extra-rounded",
    label: "Extra rounded",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="6" />
      </svg>
    ),
  },
  {
    value: "leaf",
    label: "Leaf",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <path d="M4 4h9a7 7 0 0 1 7 7v9h-9a7 7 0 0 1-7-7V4z" />
      </svg>
    ),
  },
  {
    value: "circle",
    label: "Circle",
    icon: (
      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
      </svg>
    ),
  },
];

const EYE_BALL_OPTIONS: Array<{ value: EyeBallStyle; label: string; icon: ReactNode }> = [
  {
    value: "square",
    label: "Square",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" />
      </svg>
    ),
  },
  {
    value: "rounded",
    label: "Rounded",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" rx="3" />
      </svg>
    ),
  },
  {
    value: "dot",
    label: "Dot",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="12" r="6" />
      </svg>
    ),
  },
  {
    value: "diamond",
    label: "Diamond",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <polygon points="12,5 19,12 12,19 5,12" />
      </svg>
    ),
  },
  {
    value: "leaf",
    label: "Leaf",
    icon: (
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M6 6h6a6 6 0 0 1 6 6v6h-6a6 6 0 0 1-6-6V6z" />
      </svg>
    ),
  },
];

export function StylePanel({
  style,
  setStyle,
  mergePct,
  logoWarning,
  inlaySafety,
  inlayClamped,
  proMode = false,
}: {
  style: StyleState;
  setStyle: (fn: (s: StyleState) => StyleState) => void;
  /** % of the code's modules the merged mark currently replaces, or null */
  mergePct: number | null;
  /** diagnostic when the uploaded mark can't produce a visible merge */
  logoWarning?: string | null;
  /** per-Reed-Solomon-block assessment in inlay mode */
  inlaySafety?: InlaySafety | null;
  /** true when inlay scale was capped by maxSafeInlayN */
  inlayClamped?: boolean;
  /** reveals Print Pro frame & ISO 15415:2024 dot-gain controls */
  proMode?: boolean;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [matchEyes, setMatchEyes] = useState(false);
  const dotShapeId = useId();
  const eyeFrameId = useId();
  const eyeBallId = useId();
  const mixStyleId = useId();
  const logoEdgeId = useId();
  const frameStyleId = useId();
  const exportPxInputId = useId();
  const safeExportPx = clampExportPx(style.exportPx);
  const exportPrintCm = ((safeExportPx / 300) * 2.54).toFixed(1);
  const patch = (p: Partial<StyleState>) => setStyle((s) => ({ ...s, ...p }));

  const applyLogo = (logo: string, doneMsg: string) => {
    /* Stitch needs no extra redundancy; Inlay erases data, so raise to H */
    if (style.logoMode === "inlay" && style.ec !== "H") {
      patch({ logo, ec: "H" });
      toast("success", `${doneMsg} — we turned Safety up to H so it still scans`);
    } else {
      patch({ logo });
      toast("success", doneMsg);
    }
  };

  const onLogoFile = (file: File | undefined) => {
    if (!file) return;
    /* some browsers report an empty MIME type for .svg — fall back to the extension */
    const looksSvg = /\.svg$/i.test(file.name);
    if (!file.type.startsWith("image/") && !looksSvg) {
      toast("error", "That file isn't an image");
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      toast("error", "Logo too large — keep it under 1.5 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => applyLogo(String(reader.result), "Added your picture");
    reader.onerror = () => toast("error", "Couldn't read that file — try again or use another image");
    reader.onabort = () => toast("info", "Reading the file was cancelled");
    reader.readAsDataURL(file);
  };

  return (
    <IndustrialCard id="style" stripe="var(--t-accent)">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-[17px] font-black tracking-tight text-ink">02 · Make it yours</h2>
          <Tele tone="accent">
            <Palette size={11} /> updates live
          </Tele>
        </div>

        {/* colours */}
        <div className="grid grid-cols-2 gap-3">
          <ColorField label="Code colour" value={style.fg} onChange={(v) => patch({ fg: v })} />
          <ColorField
            label="Paper colour"
            value={style.bg}
            onChange={(v) => patch({ bg: v })}
            disabled={style.transparentBg}
          />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => patch({ fg: style.bg, bg: style.fg, transparentBg: false })}
            className="inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-ink-dim transition-colors hover:border-ink hover:text-ink"
          >
            <ArrowDownUp size={12} aria-hidden="true" /> Swap colours
          </button>
          <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-bold text-ink-dim">
            <input
              type="checkbox"
              checked={style.transparentBg}
              onChange={(e) => patch({ transparentBg: e.target.checked })}
              className="h-4 w-4 accent-[var(--t-accent)]"
            />
            Transparent paper
            <Tip text="Exports without a solid background rectangle (true hollow finders + clear quiet zone) — ideal for printing on coloured fabrics, stickers, or hangtags." />
          </label>
        </div>

        {/* presets */}
        <div className="mt-4">
          <span className="mb-2 block text-[12px] font-bold text-ink-dim">Quick colours</span>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => {
              const active = style.fg === p.fg && style.bg === p.bg;
              return (
                <button
                  key={p.name}
                  type="button"
                  title={p.name}
                  aria-pressed={active}
                  onClick={() => patch({ fg: p.fg, bg: p.bg })}
                  className={`flex min-h-[28px] items-center gap-1 rounded-full border-[1.5px] py-1 pl-1 pr-2.5 text-[10.5px] font-extrabold transition-[color,background-color,border-color,box-shadow] ${
                    active
                      ? "border-ink bg-ink text-bg shadow-brutal-accent"
                      : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-ink/40"
                    style={{ background: `linear-gradient(135deg, ${p.fg} 50%, ${p.bg} 50%)` }}
                  />
                  {p.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* module & eye geometry */}
        <div className="mt-5 space-y-4">
          <div>
            <span id={dotShapeId} className="mb-2 block text-[12px] font-bold text-ink-dim">
              Dot shape
            </span>
            <div
              role="group"
              aria-labelledby={dotShapeId}
              className="grid grid-cols-4 gap-1.5 sm:grid-cols-7"
            >
              {DOT_SHAPE_OPTIONS.map((opt) => {
                const active = style.dotStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patch({ dotStyle: opt.value })}
                    className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] px-1 py-2 transition-[color,background-color,border-color,box-shadow] ${
                      active
                        ? "border-ink bg-ink text-bg shadow-brutal-accent"
                        : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                    }`}
                  >
                    {opt.icon}
                    <span className="text-center font-mono text-[8px] font-bold uppercase leading-tight tracking-[0.04em]">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                <span id={eyeFrameId}>Eye frame</span>
                <Tip
                  label="Eye frame"
                  text="The outer rings of the three big corner squares cameras lock onto first. Square reads fastest — rounded or leaf shapes are stylistic."
                />
              </div>
              <button
                type="button"
                aria-pressed={matchEyes}
                onClick={() => {
                  const next = !matchEyes;
                  setMatchEyes(next);
                  if (next) {
                    patch({ eyeBallStyle: FRAME_TO_BALL[style.eyeFrameStyle] });
                  }
                }}
                title="Keep eye frame and eye ball shapes matched"
                className={`inline-flex min-h-[24px] items-center gap-1.5 rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                  matchEyes
                    ? "border-ink bg-ink text-bg shadow-brutal-accent"
                    : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full border ${
                    matchEyes ? "border-bg bg-bg" : "border-ink-dim"
                  }`}
                />
                Match
              </button>
            </div>
            <div
              role="group"
              aria-labelledby={eyeFrameId}
              className="grid grid-cols-5 gap-1.5"
            >
              {EYE_FRAME_OPTIONS.map((opt) => {
                const active = style.eyeFrameStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      patch(
                        matchEyes
                          ? { eyeFrameStyle: opt.value, eyeBallStyle: FRAME_TO_BALL[opt.value] }
                          : { eyeFrameStyle: opt.value },
                      )
                    }
                    className={`flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] px-1.5 py-2 transition-[color,background-color,border-color,box-shadow] ${
                      active
                        ? "border-ink bg-ink text-bg shadow-brutal-accent"
                        : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                    }`}
                  >
                    {opt.icon}
                    <span className="text-center font-mono text-[8px] font-bold uppercase leading-tight tracking-[0.04em]">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span id={eyeBallId} className="mb-2 block text-[12px] font-bold text-ink-dim">
              Eye ball
            </span>
            <div
              role="group"
              aria-labelledby={eyeBallId}
              className="grid grid-cols-5 gap-1.5"
            >
              {EYE_BALL_OPTIONS.map((opt) => {
                const active = style.eyeBallStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      patch(
                        matchEyes
                          ? { eyeBallStyle: opt.value, eyeFrameStyle: BALL_TO_FRAME[opt.value] }
                          : { eyeBallStyle: opt.value },
                      )
                    }
                    className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] px-1.5 py-2 transition-[color,background-color,border-color,box-shadow] ${
                      active
                        ? "border-ink bg-ink text-bg shadow-brutal-accent"
                        : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                    }`}
                  >
                    {opt.icon}
                    <span className="text-center font-mono text-[8px] font-bold uppercase leading-tight tracking-[0.04em]">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* safety level */}
        <div className="mt-5">
          <SelectField<ECLevel>
            label="Safety level"
            tip="How tough your code is. If it gets a little dirty, smudged or torn, a tougher code still scans. Turn it up when you add a picture."
            value={style.ec}
            onChange={(v) => patch({ ec: v })}
            options={(Object.keys(EC_INFO) as ECLevel[]).map((k) => ({
              value: k,
              label: `Level ${k} — ${EC_INFO[k].label} · survives ${EC_INFO[k].recovery}`,
            }))}
          />
          <p className="mt-1.5 text-[11px] font-semibold text-ink-muted">
            Survives {EC_INFO[style.ec].recovery.toLowerCase()} · holds {EC_INFO[style.ec].capacity.toLowerCase()}
          </p>
        </div>

        {/* blank border */}
        <div className="mt-5">
          <SliderRow
            label="Blank border"
            tip="The empty ring of space around your code. Cameras need at least 4 squares of clear space here — don't put anything in it!"
            value={style.margin}
            min={0}
            max={10}
            onChange={(v) => patch({ margin: v })}
            format={(v) => `${v} squares`}
          />
          {style.margin < 4 && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold text-warn">
              <TriangleAlert size={12} /> Too thin — scanners need at least 4 squares
            </p>
          )}
        </div>

        {/* merged logo */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onLogoFile(e.dataTransfer.files?.[0]);
          }}
          className={`mt-5 rounded-[12px] border-[1.5px] border-dashed p-3.5 transition-[transform,color,background-color,border-color,box-shadow] duration-200 ${
            dragging
              ? "scale-[1.015] border-accent2 bg-accent2/10 shadow-brutal-sm"
              : "border-line bg-surface2/50"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
              Your picture in the code
              <Tip
                label="Your picture in the code"
                text="Your picture actually becomes part of the code — it's not just stuck on top! Make it bigger or fade it, and the live proof tells you right away if it still scans."
              />
            </span>
            {style.logo ? (
              <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => patch({ logo: null })}>
                <Trash2 size={12} /> Remove
              </Pill>
            ) : (
              <span className="flex flex-wrap items-center gap-1.5">
                <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => applyLogo(SAMPLE_LOGO_URL, "Added a sample picture")}>
                  <Sparkles size={12} /> Try a sample
                </Pill>
                <Pill variant="dark" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => fileRef.current?.click()}>
                  <Upload size={12} /> Upload
                </Pill>
              </span>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*,.svg"
              className="hidden"
              onChange={(e) => {
                onLogoFile(e.target.files?.[0]);
                /* reset so re-picking the very same file fires again */
                e.target.value = "";
              }}
            />
          </div>
          {style.logo && (
            <div className="mt-3 flex items-center gap-3">
              <img
                src={style.logo}
                alt="Logo merged into the code"
                className="h-11 w-11 rounded-[8px] border-[1.5px] border-ink object-contain"
              />
              <div className="flex-1 space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                    <span id={mixStyleId}>Mix style</span>
                    <Tip
                      label="Mix style"
                      text="'Behind the code' keeps every part of the code on top of your picture, so it always scans — safe at any size, even 100%. 'Into the code' lets your picture replace some of the dots — bolder look, but keep it smaller. Either way, the code's special squares (the corners, rings and timing lines) are never touched."
                    />
                  </div>
                  <Seg<"stitch" | "inlay">
                    aria-labelledby={mixStyleId}
                    value={style.logoMode}
                    onChange={(v) => {
                      /* Inlay erases data modules — always raise safety to H */
                      if (v === "inlay" && style.ec !== "H") {
                        patch({ logoMode: v, ec: "H" });
                        toast("success", "Inlay carves into the code — Safety turned up to Max");
                      } else {
                        patch({ logoMode: v });
                      }
                    }}
                    options={[
                      { value: "stitch", label: "Behind the code" },
                      { value: "inlay", label: "Into the code" },
                    ]}
                  />
                </div>
                <SliderRow
                  label="How big"
                  tip={
                    style.logoMode === "stitch"
                      ? "Drag to make your picture bigger — it can fill the whole code (100%) because the code sits safely on top of it."
                      : "Drag to make your picture bigger. With 'Into the code', going past about half can hide too much of the code — the scan check will warn you."
                  }
                  value={Math.round(style.logoScale * 100)}
                  min={10}
                  max={100}
                  onChange={(v) => patch({ logoScale: v / 100 })}
                  format={(v) => `${v}%`}
                />
                <div className="-mt-1 flex items-center gap-1.5">
                  {[25, 50, 75, 100].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => patch({ logoScale: p / 100 })}
                      aria-pressed={Math.round(style.logoScale * 100) === p}
                      className={`min-h-[24px] rounded-full border-[1.5px] px-2.5 py-1 font-mono text-micro font-bold transition-[color,background-color,border-color,box-shadow] ${
                        Math.round(style.logoScale * 100) === p
                          ? "border-ink bg-ink text-surface shadow-brutal-accent"
                          : "border-line text-ink-muted hover:border-ink hover:text-ink"
                      }`}
                    >
                      {p === 100 ? "full" : `${p}%`}
                    </button>
                  ))}
                </div>
                <SliderRow
                  label="How dark"
                  tip="Slide to make your picture look darker or lighter inside the code. If it disappears, try a darker setting."
                  value={Math.round(style.logoThreshold * 100)}
                  min={15}
                  max={85}
                  step={5}
                  onChange={(v) => patch({ logoThreshold: v / 100 })}
                  format={(v) => `${v}%`}
                />
                <SliderRow
                  label="Brightness"
                  tip="Makes the whole picture brighter or dimmer — just like your phone screen."
                  value={Math.round(style.logoBrightness * 100)}
                  min={40}
                  max={260}
                  step={5}
                  onChange={(v) => patch({ logoBrightness: v / 100 })}
                  format={(v) => `${v}%`}
                />
                <SliderRow
                  label="Pop"
                  tip="Makes the dark parts darker and the light parts lighter, so your picture stands out from the code."
                  value={Math.round(style.logoContrast * 100)}
                  min={50}
                  max={260}
                  step={5}
                  onChange={(v) => patch({ logoContrast: v / 100 })}
                  format={(v) => `${v}%`}
                />
                <SliderRow
                  label="Fade"
                  tip="Softens your picture toward the background so the code on top is easy to scan. If the scan test says it won't work, add more fade."
                  value={Math.round(style.logoFade * 100)}
                  min={0}
                  max={60}
                  step={5}
                  onChange={(v) => patch({ logoFade: v / 100 })}
                  format={(v) => `${v}%`}
                />
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                    <span id={logoEdgeId}>Picture style</span>
                    <Tip
                      label="Picture style"
                      text="Photo gives smooth, soft shading. Dotty gives a fun pattern of dots. Sharp gives hard, crisp edges."
                    />
                  </div>
                  <Seg<LogoEdge>
                    aria-labelledby={logoEdgeId}
                    value={style.logoEdge}
                    onChange={(v) => patch({ logoEdge: v })}
                    options={[
                      { value: "dither", label: "Photo" },
                      { value: "ordered", label: "Dotty" },
                      { value: "crisp", label: "Sharp" },
                    ]}
                  />
                </div>
                {style.logoMode === "stitch" ? (
                  <p className="flex items-center gap-1.5 text-[11px] font-bold text-ok">
                    ✓ Safe at any size — the whole code sits on top of your picture
                  </p>
                ) : inlaySafety ? (
                  <p
                    className={`flex items-center gap-1.5 text-[11px] font-bold ${
                      !inlaySafety.ok
                        ? "text-danger"
                        : inlaySafety.worstBlockPct >= 55
                          ? "text-warn"
                          : "text-ok"
                    }`}
                  >
                    {!inlaySafety.ok ? (
                      <>
                        <TriangleAlert size={12} /> {inlaySafety.reason}
                      </>
                    ) : (
                      <>
                        ✓ Uses {Math.round(inlaySafety.worstBlockPct)}% of weakest correction block
                        {inlayClamped ? ` (auto-capped at safe ${WORST_BLOCK_BUDGET_PCT}% limit)` : ""}
                      </>
                    )}
                  </p>
                ) : (
                  mergePct !== null && (
                    <p
                      className={`flex items-center gap-1.5 text-[11px] font-bold ${
                        mergePct > INLAY_AREA_SAFE * 100
                        ? "text-danger"
                        : mergePct > INLAY_AREA_WARN * 100
                          ? "text-warn"
                          : "text-ok"
                      }`}
                    >
                      {mergePct > INLAY_AREA_SAFE * 100 ? (
                        <>
                          <TriangleAlert size={12} /> Too busy to scan — make your picture smaller
                        </>
                      ) : mergePct > INLAY_AREA_WARN * 100 ? (
                        <>
                          <TriangleAlert size={12} /> Getting busy — try more Fade or a smaller picture
                        </>
                      ) : (
                        <>✓ Still easy to scan</>
                      )}
                    </p>
                  )
                )}
              </div>
            </div>
          )}
          {style.logo && style.logoMode === "inlay" && style.ec !== "H" && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-danger">
              <TriangleAlert size={12} /> "Into the code" needs the Safety level set to H — or use "Behind the code".
            </p>
          )}
          {style.logo && logoWarning && (
            <p className="mt-2 flex items-start gap-1.5 text-[11px] font-bold leading-snug text-warn">
              <TriangleAlert size={12} className="mt-0.5 shrink-0" /> {logoWarning}
            </p>
          )}
          {!style.logo && (
            <p className="mt-2 text-[10.5px] font-medium leading-snug text-ink-muted">
              Add a picture — or drop it right here! It becomes part of your code (not a sticker on
              top), and the live proof tells you instantly if it still scans.
            </p>
          )}
        </div>

        {/* Print Pro: CTA frame & ISO/IEC 15415:2024 dot-gain compensation */}
        {proMode && (
          <div className="mt-5 space-y-4 rounded-[12px] border-[1.5px] border-ink/25 bg-surface2/55 p-3.5">
            <div>
              <span id={frameStyleId} className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                Frame & caption
                <Tip text="Adds a call-to-action strip strictly outside the 4-module quiet zone so scanning is never affected." />
              </span>
              <Seg<FrameStyle>
                aria-labelledby={frameStyleId}
                value={style.frameStyle}
                onChange={(v) => patch({ frameStyle: v })}
                options={[
                  { value: "none", label: "None" },
                  { value: "bottom", label: "Bottom" },
                  { value: "top", label: "Top" },
                  { value: "box", label: "Box" },
                ]}
              />
              {style.frameStyle !== "none" && (() => {
                const effectiveBg = style.transparentBg ? "transparent" : style.bg;
                const { fill: effectiveFrameFill, ink: effectiveCaptionInk } = resolveFrameColors({
                  fg: style.fg,
                  bg: effectiveBg,
                  frameColor: style.frameColor,
                  frameTextColor: style.frameTextColor,
                });
                const isAutoCaption = style.frameTextColor === null;
                const frameContrast = contrastRatio(effectiveFrameFill, effectiveCaptionInk);
                const lowContrast = frameContrast < 4.5;
                const normalizedCaption = style.frameText.trim().toUpperCase();

                return (
                  <div className="mt-2.5 space-y-3">
                    <div>
                      <input
                        value={style.frameText}
                        maxLength={32}
                        onChange={(e) => patch({ frameText: e.target.value })}
                        aria-label="Frame caption text"
                        placeholder="SCAN ME"
                        className="w-full rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1.5 text-[12.5px] font-bold text-ink shadow-brutal-sm"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {CTA_PRESETS.map((preset) => {
                          const active = normalizedCaption === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              aria-pressed={active}
                              onClick={() => patch({ frameText: preset })}
                              className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.06em] transition-colors ${
                                active
                                  ? "border-ink bg-ink text-bg"
                                  : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>
                      {sanitizePdfText(style.frameText).hadUnsupportedChars && (
                        <p className="mt-1.5 text-[10.5px] font-bold text-warn">
                          PDF/EPS captions use Latin-1 Helvetica — emoji/non-Latin characters appear in PNG/SVG only.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <ColorField
                        label="Frame colour"
                        value={effectiveFrameFill}
                        onChange={(v) => patch({ frameColor: v })}
                      />
                      <ColorField
                        label="Caption colour"
                        value={effectiveCaptionInk}
                        onChange={(v) => patch({ frameTextColor: v })}
                        headerRight={
                          <button
                            type="button"
                            aria-pressed={isAutoCaption}
                            onClick={() => patch({ frameTextColor: null })}
                            title="Automatically pick high-contrast caption ink"
                            className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.08em] transition-colors ${
                              isAutoCaption
                                ? "bg-ink text-bg"
                                : "border border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                            }`}
                          >
                            Auto
                          </button>
                        }
                      />
                    </div>

                    {lowContrast ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-warn">
                        <span className="flex items-center gap-1.5">
                          <TriangleAlert size={12} className="shrink-0" aria-hidden="true" />
                          Low caption contrast ({frameContrast.toFixed(1)}:1 — aim for 4.5:1+)
                        </span>
                        {!isAutoCaption && (
                          <button
                            type="button"
                            onClick={() => patch({ frameTextColor: null })}
                            className="rounded-full border border-warn/60 bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink"
                          >
                            Reset to Auto
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-ok">
                        <Check size={12} className="shrink-0" aria-hidden="true" />
                        Contrast {frameContrast.toFixed(1)}:1 · Easy to read
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>

            <div>
              <SliderRow
                label="Ink spread (dot gain)"
                tip="ISO/IEC 15415:2024 Print Growth compensation — slightly insets dark squares so ink bleeding on porous cotton, knit, or flexo presses doesn't close gaps. Try 4–8% for fabric."
                value={Math.round(style.dotGain * 100)}
                min={0}
                max={12}
                step={1}
                onChange={(v) => patch({ dotGain: v / 100 })}
                format={(v) => (v === 0 ? "Off" : `−${v}%`)}
              />
            </div>
          </div>
        )}

        {/* export size */}
        <div className="mt-5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={exportPxInputId}
              className="flex items-center gap-1.5 text-[12px] font-bold text-ink-dim"
            >
              Picture size for saving
              <Tip
                label="Picture size for saving"
                text="Output pixel dimensions for PNG export (128–4096 px). 1024 px is great for everyday printing; 2048–4096 px is ideal for large posters."
              />
            </label>
            <div className="flex items-center gap-2">
              <ClampedNumberInput
                id={exportPxInputId}
                value={safeExportPx}
                min={MIN_EXPORT_PX}
                max={MAX_EXPORT_PX}
                onCommit={(exportPx) => patch({ exportPx })}
                unit="px"
                ariaLabel="Picture size in pixels"
                size="md"
              />
              <span className="font-mono text-[11px] font-semibold text-ink-muted">
                {exportPrintCm} cm at 300 DPI
              </span>
            </div>
          </div>
          <input
            type="range"
            aria-label="Picture size slider"
            min={MIN_EXPORT_PX}
            max={MAX_EXPORT_PX}
            step={1}
            value={safeExportPx}
            onChange={(e) => patch({ exportPx: clampExportPx(Number(e.target.value)) })}
            className="qr-slider h-7 w-full cursor-pointer appearance-none rounded-full bg-transparent"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {EXPORT_PX_PRESETS.map((px) => {
              const active = safeExportPx === px;
              return (
                <button
                  key={px}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ exportPx: px })}
                  className={`min-h-[26px] rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-micro font-bold transition-colors ${
                    active
                      ? "border-ink bg-ink text-bg"
                      : "border-line bg-surface text-ink-muted hover:border-ink hover:text-ink"
                  }`}
                >
                  {px}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </IndustrialCard>
  );
}
