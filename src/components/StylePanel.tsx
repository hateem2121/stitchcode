import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowDownUp, ChevronDown, Upload, Trash2, TriangleAlert, Palette, Sparkles } from "lucide-react";
import type { ECLevel, DotStyle, CornerStyle, LogoEdge, FrameStyle } from "../lib/qr";
import { EC_INFO, INLAY_AREA_SAFE, INLAY_AREA_WARN } from "../lib/qr";
import { WORST_BLOCK_BUDGET_PCT, type InlaySafety } from "../lib/qrSafety";
import { sanitizePdfText } from "../lib/pdf";
import type { StyleState } from "../lib/style";
import { SAMPLE_LOGO_URL } from "../lib/sample";
import { ColorField, IndustrialCard, Pill, Seg, SelectField, SliderRow, Tele, Tip, useToast } from "./ui";

export interface StyleJumpRequest {
  target: "frame" | "dotGain";
  seq: number;
}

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

function AccordionSection({
  id,
  title,
  badge,
  summary,
  summaryTone = "neutral",
  open,
  onToggle,
  highlight = false,
  className = "",
  onDragOver,
  onDragLeave,
  onDrop,
  sectionRef,
  children,
}: {
  id?: string;
  title: string;
  badge?: string;
  summary?: string;
  summaryTone?: "neutral" | "warn" | "accent";
  open: boolean;
  onToggle: () => void;
  highlight?: boolean;
  className?: string;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  sectionRef?: React.RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const triggerId = useId();
  const panelId = useId();
  const summaryCls = {
    neutral: "border-line bg-surface2 text-ink-dim",
    warn: "border-warn/50 bg-warn/10 text-warn",
    accent: "border-accent/50 bg-accent/15 text-ink",
  }[summaryTone];

  return (
    <div
      ref={sectionRef}
      id={id}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`overflow-hidden rounded-[12px] border-[1.5px] transition-colors ${
        highlight
          ? "border-accent bg-accent/[0.04] shadow-brutal-sm"
          : "border-ink bg-surface"
      } ${className}`}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={`flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors ${
          highlight
            ? "bg-accent/10 hover:bg-accent/15"
            : "bg-surface hover:bg-surface2/70"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-extrabold tracking-tight text-ink">
          {badge && (
            <span className="shrink-0 rounded-[5px] border border-ink bg-accent px-1.5 py-[2px] font-mono text-[9.5px] font-extrabold uppercase tracking-[0.08em] text-accent-ink">
              {badge}
            </span>
          )}
          <span className="truncate">{title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {summary && (
            <span
              className={`rounded-[6px] border px-2 py-0.5 font-mono text-[10.5px] font-bold ${summaryCls}`}
            >
              {summary}
            </span>
          )}
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`shrink-0 text-ink-dim transition-transform duration-200 ${
              open ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>
      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        hidden={!open}
        className={`border-t px-3.5 pb-4 pt-3.5 ${
          highlight ? "border-accent/30" : "border-line-soft"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

export function StylePanel({
  style,
  setStyle,
  mergePct,
  logoWarning,
  inlaySafety,
  inlayClamped,
  proMode = false,
  jumpRequest = null,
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
  /** external quick-jump cue from the Print Pro feature bar */
  jumpRequest?: StyleJumpRequest | null;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const proSectionRef = useRef<HTMLDivElement>(null);
  const frameWrapRef = useRef<HTMLDivElement>(null);
  const dotGainWrapRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  /* Accordion disclosure state — core colour & shape open by default */
  const [colorsOpen, setColorsOpen] = useState(true);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [logoOpen, setLogoOpen] = useState(() => Boolean(style.logo));
  const [proOpen, setProOpen] = useState(() => proMode);
  const [exportSizeOpen, setExportSizeOpen] = useState(false);
  const [proHighlighted, setProHighlighted] = useState(() => proMode);

  /* Sync disclosure state during render when a logo is added, Print Pro turns on,
     or a Print Pro quick-jump chip is clicked (avoids setState-in-effect warnings). */
  const [prevHasLogo, setPrevHasLogo] = useState(Boolean(style.logo));
  const hasLogo = Boolean(style.logo);
  if (prevHasLogo !== hasLogo) {
    setPrevHasLogo(hasLogo);
    if (hasLogo) {
      setLogoOpen(true);
    }
  }

  const [prevProMode, setPrevProMode] = useState(proMode);
  if (prevProMode !== proMode) {
    setPrevProMode(proMode);
    if (proMode) {
      setProOpen(true);
      setProHighlighted(true);
    } else {
      setProHighlighted(false);
    }
  }

  const jumpSeq = jumpRequest?.seq ?? 0;
  const [prevJumpSeq, setPrevJumpSeq] = useState(jumpSeq);
  if (prevJumpSeq !== jumpSeq) {
    setPrevJumpSeq(jumpSeq);
    if (jumpSeq > 0) {
      setProOpen(true);
      setProHighlighted(true);
    }
  }

  /* Scroll & focus target control when Print Pro quick-jump fires */
  useEffect(() => {
    if (!jumpRequest || !proMode) return;
    proSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
    const targetWrap =
      jumpRequest.target === "dotGain" ? dotGainWrapRef.current : frameWrapRef.current;
    const focusable = targetWrap?.querySelector<HTMLElement>(
      'input, button[tabindex="0"], button, [tabindex="0"]',
    );
    focusable?.focus?.({ preventScroll: true });
  }, [jumpRequest, proMode]);

  const dotShapeId = useId();
  const cornerStyleId = useId();
  const mixStyleId = useId();
  const logoEdgeId = useId();
  const frameStyleId = useId();
  const patch = (p: Partial<StyleState>) => setStyle((s) => ({ ...s, ...p }));

  const applyLogo = (logo: string, doneMsg: string) => {
    setLogoOpen(true);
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

  const activePreset = PRESETS.find((p) => p.fg === style.fg && p.bg === style.bg);
  const dotLabel =
    style.dotStyle === "square" ? "Square" : style.dotStyle === "rounded" ? "Rounded" : "Dots";
  const safetySummary = `Level ${style.ec} · ${style.margin} ${style.margin === 1 ? "square" : "squares"}`;
  const logoSummary = style.logo
    ? `${style.logoMode === "stitch" ? "Behind" : "Into"} · ${Math.round(style.logoScale * 100)}%`
    : "None · Upload";
  const proSummary = `${
    style.frameStyle === "none"
      ? "No frame"
      : `${style.frameStyle[0].toUpperCase()}${style.frameStyle.slice(1)} frame`
  } · ${style.dotGain === 0 ? "0% spread" : `−${Math.round(style.dotGain * 100)}%`}`;

  return (
    <IndustrialCard id="style" stripe="var(--t-accent)">
      <div className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-[17px] font-black tracking-tight text-ink">02 · Make it yours</h2>
          <Tele tone="accent">
            <Palette size={11} /> {proMode ? "Print Pro controls" : "updates live"}
          </Tele>
        </div>

        <div className="space-y-2.5">
          {/* 1 · Colors & shape (open by default) */}
          <AccordionSection
            title="Colors & shape"
            summary={!colorsOpen ? `${activePreset?.name ?? style.fg.toUpperCase()} · ${dotLabel}` : undefined}
            open={colorsOpen}
            onToggle={() => setColorsOpen((v) => !v)}
          >
            {/* colours */}
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Code colour" value={style.fg} onChange={(v) => patch({ fg: v })} />
              <div className={style.transparentBg ? "pointer-events-none opacity-45" : ""}>
                <ColorField label="Paper colour" value={style.bg} onChange={(v) => patch({ bg: v })} />
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => patch({ fg: style.bg, bg: style.fg, transparentBg: false })}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 py-2 text-[11px] font-extrabold uppercase tracking-[0.06em] text-ink-dim transition-colors hover:border-ink hover:text-ink"
              >
                <ArrowDownUp size={12} aria-hidden="true" /> Swap colours
              </button>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[11.5px] font-bold text-ink-dim">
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
                      className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] py-1.5 pl-2 pr-3 text-[11px] font-extrabold transition-[color,background-color,border-color,box-shadow] ${
                        active
                          ? "border-ink bg-ink text-bg shadow-brutal-accent"
                          : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-ink/40"
                        style={{ background: `linear-gradient(135deg, ${p.fg} 50%, ${p.bg} 50%)` }}
                      />
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* module geometry */}
            <div className="mt-4 space-y-3.5">
              <div>
                <span id={dotShapeId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                  Dot shape
                </span>
                <Seg<DotStyle>
                  aria-labelledby={dotShapeId}
                  value={style.dotStyle}
                  onChange={(v) => patch({ dotStyle: v })}
                  options={[
                    { value: "square", label: "Square" },
                    { value: "rounded", label: "Rounded" },
                    { value: "dots", label: "Dots" },
                  ]}
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                  <span id={cornerStyleId}>Corner squares</span>
                  <Tip
                    label="Corner squares"
                    text="The three big squares cameras lock onto first. Square reads fastest — rounding is purely a style choice."
                  />
                </div>
                <Seg<CornerStyle>
                  aria-labelledby={cornerStyleId}
                  value={style.cornerStyle}
                  onChange={(v) => patch({ cornerStyle: v })}
                  options={[
                    { value: "square", label: "Square" },
                    { value: "rounded", label: "Rounded" },
                  ]}
                />
              </div>
            </div>
          </AccordionSection>

          {/* 2 · Safety & border (collapsed by default) */}
          <AccordionSection
            title="Safety & border"
            summary={safetySummary}
            summaryTone={style.margin < 4 ? "warn" : "neutral"}
            open={safetyOpen}
            onToggle={() => setSafetyOpen((v) => !v)}
          >
            {/* safety level */}
            <div>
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
            <div className="mt-4">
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
          </AccordionSection>

          {/* 3 · Your picture in the code (collapsed when empty, auto-expanded when added) */}
          <AccordionSection
            title="Your picture in the code"
            summary={logoSummary}
            summaryTone={style.logo ? "accent" : "neutral"}
            open={logoOpen}
            onToggle={() => setLogoOpen((v) => !v)}
            className={dragging ? "scale-[1.01] border-accent2! bg-accent2/10! shadow-brutal-sm" : ""}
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
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                Stitch or inlay a mark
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
              <div className="mt-3 flex items-start gap-3">
                <img
                  src={style.logo}
                  alt="Logo merged into the code"
                  className="h-11 w-11 shrink-0 rounded-[8px] border-[1.5px] border-ink object-contain"
                />
                <div className="min-w-0 flex-1 space-y-3">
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
                  <div className="-mt-1 flex flex-wrap items-center gap-1.5">
                    {[25, 50, 75, 100].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => patch({ logoScale: p / 100 })}
                        aria-pressed={Math.round(style.logoScale * 100) === p}
                        className={`min-h-[44px] min-w-[44px] cursor-pointer rounded-full border-[1.5px] px-3 py-1 font-mono text-micro font-bold transition-[color,background-color,border-color,box-shadow] ${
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
          </AccordionSection>

          {/* 4 · Print Pro: Frame & dot gain (visible & auto-highlighted in Print Pro) */}
          {proMode && (
            <AccordionSection
              id="style-pro-section"
              sectionRef={proSectionRef}
              badge="Print Pro"
              title="Frame & dot gain"
              summary={!proOpen ? proSummary : undefined}
              summaryTone="accent"
              open={proOpen}
              onToggle={() => setProOpen((v) => !v)}
              highlight={proHighlighted}
            >
              <div className="space-y-4">
                <div ref={frameWrapRef}>
                  <span id={frameStyleId} className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                    CTA frame
                    <Tip
                      label="CTA frame"
                      text="Adds a call-to-action strip strictly outside the 4-module quiet zone so scanning is never affected."
                    />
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
                  {style.frameStyle !== "none" && (
                    <div className="mt-2.5">
                      <input
                        value={style.frameText}
                        maxLength={32}
                        onChange={(e) => patch({ frameText: e.target.value })}
                        aria-label="Frame caption text"
                        placeholder="SCAN ME"
                        className="min-h-[44px] w-full rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1.5 text-[12.5px] font-bold text-ink shadow-brutal-sm"
                      />
                      {sanitizePdfText(style.frameText).hadUnsupportedChars && (
                        <p className="mt-1.5 text-[10.5px] font-bold text-warn">
                          PDF captions use Latin-1 Helvetica — emoji/non-Latin characters appear in PNG/SVG only.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div ref={dotGainWrapRef}>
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
            </AccordionSection>
          )}

          {/* 5 · Export size (collapsed by default with current pixel badge) */}
          <AccordionSection
            title="Export size"
            summary={`${style.exportPx} px`}
            open={exportSizeOpen}
            onToggle={() => setExportSizeOpen((v) => !v)}
          >
            <SelectField<string>
              label="Picture size for saving"
              tip="How big the picture you save will be. 1024 is perfect for printing, 2048 for really big posters."
              value={String(style.exportPx)}
              onChange={(v) => patch({ exportPx: Number(v) })}
              options={[
                { value: "256", label: "256 px — small screens" },
                { value: "512", label: "512 px — web & small print" },
                { value: "1024", label: "1024 px — printing (best)" },
                { value: "2048", label: "2048 px — big posters" },
              ]}
            />
          </AccordionSection>
        </div>
      </div>
    </IndustrialCard>
  );
}
