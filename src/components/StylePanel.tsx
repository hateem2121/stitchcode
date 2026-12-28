import { useId, useRef, useState } from "react";
import { ArrowDownUp, Check, RotateCcw, Upload, Trash2, TriangleAlert, Palette, Sparkles } from "lucide-react";
import type { ECLevel, DotStyle, CornerStyle, LogoEdge, FrameStyle } from "../lib/qr";
import { contrastRatio, EC_INFO, resolveFrameColors } from "../lib/qr";
import { classifyLogoSafety, type InlaySafety } from "../lib/qrSafety";
import { sanitizePdfText } from "../lib/pdfText";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import {
  clampExportPx,
  DEFAULT_STYLE,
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

export function StylePanel({
  style,
  setStyle,
  mergePct,
  logoWarning,
  inlaySafety,
  inlayClamped,
  proMode = false,
  onSwitchToPro,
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
  /** lets Studio users jump straight to Print Pro if a Print Pro frame/dot-gain is active */
  onSwitchToPro?: () => void;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const dotShapeId = useId();
  const cornerStyleId = useId();
  const mixStyleId = useId();
  const logoEdgeId = useId();
  const frameStyleId = useId();
  const exportPxInputId = useId();
  const safeExportPx = clampExportPx(style.exportPx);
  const exportPrintCm = ((safeExportPx / 300) * 2.54).toFixed(1);
  const logoSafety = style.logo
    ? classifyLogoSafety({
        logoMode: style.logoMode,
        ec: style.ec,
        inlaySafety,
        inlayClamped,
        areaPct: mergePct,
      })
    : null;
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
    reader.onload = () => {
      if (looksSvg || file.type === "image/svg+xml") {
        // Sanitize uploaded SVGs before storing as data URI (strips <script> and event handlers)
        const cleanSvg = sanitizeSvg(String(reader.result ?? ""));
        if (!cleanSvg || !cleanSvg.includes("<svg")) {
          toast("error", "That SVG file doesn't contain valid artwork");
          return;
        }
        applyLogo(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(cleanSvg)}`, "Added your picture");
      } else {
        applyLogo(String(reader.result), "Added your picture");
      }
    };
    reader.onerror = () => toast("error", "Couldn't read that file — try again or use another image");
    reader.onabort = () => toast("info", "Reading the file was cancelled");
    if (looksSvg || file.type === "image/svg+xml") {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
  };

  const isStyleModified =
    style.fg !== DEFAULT_STYLE.fg ||
    style.bg !== DEFAULT_STYLE.bg ||
    style.transparentBg !== DEFAULT_STYLE.transparentBg ||
    style.dotStyle !== DEFAULT_STYLE.dotStyle ||
    style.cornerStyle !== DEFAULT_STYLE.cornerStyle ||
    style.ec !== DEFAULT_STYLE.ec ||
    style.margin !== DEFAULT_STYLE.margin ||
    style.logo !== null ||
    style.frameStyle !== DEFAULT_STYLE.frameStyle ||
    style.dotGain !== DEFAULT_STYLE.dotGain ||
    style.exportPx !== DEFAULT_STYLE.exportPx;

  return (
    <IndustrialCard id="style" stripe="var(--t-accent)">
      <div className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-[17px] font-black tracking-tight text-ink">02 · Make it yours</h2>
          <div className="flex items-center gap-2">
            {isStyleModified && (
              <button
                type="button"
                onClick={() => {
                  const prev = style;
                  setStyle(() => ({ ...DEFAULT_STYLE }));
                  toast("info", "Style reset to defaults", {
                    label: "Undo",
                    onClick: () => setStyle(() => prev),
                  });
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 font-mono text-[11.5px] font-bold uppercase tracking-[0.05em] text-ink-dim transition-colors hover:border-ink hover:text-ink lg:min-h-[30px] lg:px-2.5 lg:text-[11px]"
              >
                <RotateCcw size={12} aria-hidden="true" /> Reset style
              </button>
            )}
            <Tele tone="accent">
              <Palette size={11} aria-hidden="true" /> updates live
            </Tele>
          </div>
        </div>

        {/* colours */}
        <div className="grid grid-cols-2 gap-3">
          <ColorField label="Code colour" value={style.fg} onChange={(v) => patch({ fg: v })} placeholder="#1c1c1a" />
          <ColorField
            label="Paper colour"
            value={style.bg}
            onChange={(v) => patch({ bg: v })}
            disabled={style.transparentBg}
            placeholder="#ffffff"
          />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => patch({ fg: style.bg, bg: style.fg, transparentBg: false })}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[12px] font-extrabold uppercase tracking-[0.05em] text-ink-dim transition-colors hover:border-ink hover:text-ink lg:min-h-[32px] lg:text-[11.5px]"
          >
            <ArrowDownUp size={13} aria-hidden="true" /> Swap colours
          </button>
          <div className="flex items-center gap-1.5">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[12px] font-bold text-ink-dim lg:min-h-[32px]">
              <input
                id="style-transparent-paper"
                name="transparentPaper"
                type="checkbox"
                checked={style.transparentBg}
                onChange={(e) => patch({ transparentBg: e.target.checked })}
                className="h-5 w-5 accent-accent"
              />
              Transparent paper
            </label>
            <Tip
              label="Transparent paper"
              text="Removes the solid white box behind your QR code so it sits directly on coloured paper, stickers, or hangtags. Avoid dark surfaces unless you use bright ink."
            />
          </div>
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
                  className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] py-1.5 pl-1.5 pr-3 text-[12px] font-extrabold transition-[color,background-color,border-color,box-shadow] lg:min-h-[32px] lg:py-1 lg:pl-1 lg:pr-2.5 lg:text-[11.5px] ${
                    active
                      ? "border-ink bg-active-bg text-active-ink shadow-brutal-accent"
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

        {/* module geometry */}
        <div className="mt-5 space-y-3.5">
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
              <span className="flex flex-wrap items-center gap-1.5">
                <Pill variant="ghost" className="px-3! py-1.5! text-[10.5px]!" onClick={() => fileRef.current?.click()}>
                  <Upload size={12} aria-hidden="true" /> Replace
                </Pill>
                <Pill variant="ghost" className="px-3! py-1.5! text-[10.5px]!" onClick={() => patch({ logo: null })}>
                  <Trash2 size={12} aria-hidden="true" /> Remove
                </Pill>
              </span>
            ) : (
              <span className="flex flex-wrap items-center gap-1.5">
                <Pill
                  variant="ghost"
                  className="min-h-[44px] px-3.5! py-1.5! text-[11.5px]! lg:min-h-[32px]"
                  onClick={() => {
                    patch({
                      logo: SAMPLE_LOGO_URL,
                      logoMode: "stitch",
                      logoScale: 0.48,
                      logoBrightness: 1.1,
                      logoContrast: 1.45,
                      logoFade: 0.15,
                      logoEdge: "crisp",
                    });
                    toast("success", "Added a sample picture — tuned to stand out cleanly");
                  }}
                >
                  <Sparkles size={13} aria-hidden="true" /> Try a sample
                </Pill>
                <Pill variant="dark" className="min-h-[44px] px-3.5! py-1.5! text-[11.5px]! lg:min-h-[32px]" onClick={() => fileRef.current?.click()}>
                  <Upload size={13} aria-hidden="true" /> Upload
                </Pill>
              </span>
            )}
            <input
              ref={fileRef}
              id="style-logo-upload"
              name="logoUpload"
              type="file"
              accept="image/*,.svg"
              aria-label="Upload picture to merge into QR code"
              className="hidden"
              onChange={(e) => {
                onLogoFile(e.target.files?.[0]);
                /* reset so re-picking the very same file fires again */
                e.target.value = "";
              }}
            />
          </div>
          {style.logo && (
            <div className="mt-3 space-y-3">
              {/* Top-aligned checkerboard logo preview bar — eliminates the old 56px vertical empty gutter */}
              <div className="flex items-center gap-3 rounded-[10px] border border-line bg-surface px-3 py-2">
                <img
                  src={style.logo}
                  alt="Logo merged into the code"
                  className="bg-checkerboard-sm h-11 w-11 shrink-0 rounded-[8px] border-[1.5px] border-ink object-contain p-0.5"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-extrabold text-ink">
                    {style.logoMode === "stitch"
                      ? proMode
                        ? "Stitched behind lattice (3× halftone)"
                        : "Blended softly behind the squares"
                      : proMode
                        ? "Inlaid into data modules"
                        : "Cut neatly into the center"}
                  </p>
                  <p className="text-[11.5px] font-medium text-ink-muted">
                    {style.logoMode === "stitch"
                      ? "Corner targets protected — scans reliably"
                      : "Size auto-capped so your code still scans"}
                  </p>
                </div>
              </div>
              <div className="space-y-3">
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
                      className={`min-h-[44px] cursor-pointer rounded-full border-[1.5px] px-3 py-1 font-mono text-[11.5px] font-bold transition-[color,background-color,border-color,box-shadow] lg:min-h-[30px] lg:px-2.5 lg:text-[11px] ${
                        Math.round(style.logoScale * 100) === p
                          ? "border-ink bg-active-bg text-active-ink shadow-brutal-accent"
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
                {logoSafety && (
                  <p
                    className={`flex items-center gap-1.5 text-[11px] font-bold ${
                      logoSafety.severity === "danger"
                        ? "text-danger"
                        : logoSafety.severity === "warn"
                          ? "text-warn"
                          : "text-ok"
                    }`}
                  >
                    {logoSafety.severity === "ok" ? (
                      <>✓ {logoSafety.message}</>
                    ) : (
                      <>
                        <TriangleAlert size={12} className="shrink-0" /> {logoSafety.message}
                      </>
                    )}
                  </p>
                )}
              </div>
            </div>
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

        {/* Notice in Studio mode if Print Pro frame or dot-gain is still active (never trap users!) */}
        {!proMode && (style.frameStyle !== "none" || style.dotGain > 0) && (
          <div
            role="note"
            data-testid="studio-pro-settings-notice"
            className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border-[1.5px] border-warn/45 bg-warn/10 px-3.5 py-2.5 text-[12px] font-bold text-ink"
          >
            <span>
              Print Pro{" "}
              {style.frameStyle !== "none" && style.dotGain > 0
                ? `"${style.frameText || "SCAN ME"}" frame & ink-spread`
                : style.frameStyle !== "none"
                  ? `"${style.frameText || "SCAN ME"}" frame`
                  : "ink-spread adjustment"}{" "}
              is active on this code.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  patch({ frameStyle: "none", dotGain: 0 });
                  toast("info", "Removed Print Pro frame & ink settings");
                }}
                className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-ink bg-surface px-3 py-1 text-[11.5px] font-extrabold text-ink hover:bg-surface2 lg:min-h-[30px]"
              >
                Remove
              </button>
              {onSwitchToPro && (
                <button
                  type="button"
                  onClick={onSwitchToPro}
                  className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-ink bg-active-bg px-3 py-1 text-[11.5px] font-extrabold text-active-ink lg:min-h-[30px]"
                >
                  Edit in Print Pro
                </button>
              )}
            </div>
          </div>
        )}

        {/* Print Pro: CTA frame & ISO/IEC 15415:2024 dot-gain compensation */}
        {proMode && (
          <div className="mt-5 space-y-4 rounded-[12px] border-[1.5px] border-ink/25 bg-surface2/55 p-3.5">
            <div>
              <span id={frameStyleId} className="mb-1.5 flex items-center gap-1.5 text-[12px] font-bold text-ink-dim">
                Frame & caption
                <Tip
                  label="Frame & caption"
                  text="Adds a call-to-action strip strictly outside the 4-square blank border so scanning is never affected."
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
                        id="style-frame-caption"
                        name="frameCaption"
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
                              className={`min-h-[28px] cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.06em] transition-colors ${
                                active
                                  ? "border-ink bg-active-bg text-active-ink"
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
                        headerRight={
                          style.frameColor !== null ? (
                            <button
                              type="button"
                              onClick={() => patch({ frameColor: null })}
                              title="Match code foreground colour"
                              className="min-h-[36px] cursor-pointer rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-dim hover:border-ink hover:text-ink lg:min-h-[26px]"
                            >
                              Match code
                            </button>
                          ) : undefined
                        }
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
                            className={`min-h-[36px] cursor-pointer rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] transition-colors lg:min-h-[26px] ${
                              isAutoCaption
                                ? "bg-active-bg text-active-ink"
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
                            className="min-h-[28px] cursor-pointer rounded-full border border-warn/60 bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink"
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
            id="style-export-px-slider"
            name="exportPxSlider"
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
                  className={`min-h-[28px] cursor-pointer rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-micro font-bold transition-colors ${
                    active
                      ? "border-ink bg-active-bg text-active-ink"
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
