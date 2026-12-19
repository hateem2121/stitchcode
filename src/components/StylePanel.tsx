import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowDownUp,
  Camera,
  Lock,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import type { ECLevel, DotStyle, CornerStyle, LogoEdge, FrameStyle } from "../lib/qr";
import { EC_INFO, INLAY_AREA_SAFE, INLAY_AREA_WARN } from "../lib/qr";
import { WORST_BLOCK_BUDGET_PCT, type InlaySafety } from "../lib/qrSafety";
import { sanitizePdfText } from "../lib/pdf";
import type { StyleState } from "../lib/style";
import { SAMPLE_LOGO_URL } from "../lib/sample";
import {
  TEMPLATE_NAME_MAX,
  TEMPLATES_MAX,
  styleMatchesTemplate,
  type BrandTemplate,
} from "../lib/templates";
import { ColorField, IndustrialCard, Pill, Seg, SelectField, SliderRow, Tele, Tip, useToast } from "./ui";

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
  templates = [],
  vaultLocked = false,
  onSaveTemplate,
  onApplyTemplate,
  onRenameTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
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
  /** saved brand templates loaded from the encrypted vault */
  templates?: BrandTemplate[];
  /** true while the passphrase-protected vault is locked */
  vaultLocked?: boolean;
  onSaveTemplate?: (name: string) => Promise<boolean> | boolean;
  onApplyTemplate?: (template: BrandTemplate) => void;
  onRenameTemplate?: (id: string, name: string) => Promise<boolean> | boolean;
  onUpdateTemplate?: (id: string) => Promise<boolean> | boolean;
  onDeleteTemplate?: (id: string) => Promise<void> | void;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const saveInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [templateBusy, setTemplateBusy] = useState(false);
  const dotShapeId = useId();
  const cornerStyleId = useId();
  const mixStyleId = useId();
  const logoEdgeId = useId();
  const frameStyleId = useId();
  const patch = (p: Partial<StyleState>) => setStyle((s) => ({ ...s, ...p }));

  useEffect(() => {
    if (savingTemplate) saveInputRef.current?.focus();
  }, [savingTemplate]);

  useEffect(() => {
    if (editingId) editInputRef.current?.focus();
  }, [editingId]);

  const editingTemplate = editingId ? templates.find((t) => t.id === editingId) ?? null : null;
  const atTemplateLimit = templates.length >= TEMPLATES_MAX;

  const openSaveForm = () => {
    if (vaultLocked) return;
    if (atTemplateLimit) {
      toast("error", `Template limit reached (${TEMPLATES_MAX}) — delete one to save a new style`);
      return;
    }
    setEditingId(null);
    setDraftName("");
    setSavingTemplate(true);
  };

  const handleSaveTemplate = async () => {
    const trimmed = draftName.trim();
    if (!trimmed || !onSaveTemplate) return;
    setTemplateBusy(true);
    try {
      const ok = await onSaveTemplate(trimmed);
      if (ok) {
        setDraftName("");
        setSavingTemplate(false);
      }
    } finally {
      setTemplateBusy(false);
    }
  };

  const startEditTemplate = (tpl: BrandTemplate) => {
    setSavingTemplate(false);
    setEditingId(tpl.id);
    setEditName(tpl.name);
  };

  const handleRenameTemplate = async () => {
    if (!editingTemplate || !onRenameTemplate) return;
    const trimmed = editName.trim();
    if (!trimmed) return;
    setTemplateBusy(true);
    try {
      const ok = await onRenameTemplate(editingTemplate.id, trimmed);
      if (ok) setEditingId(null);
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleUpdateTemplate = async () => {
    if (!editingTemplate || !onUpdateTemplate) return;
    setTemplateBusy(true);
    try {
      const ok = await onUpdateTemplate(editingTemplate.id);
      if (ok) setEditingId(null);
    } finally {
      setTemplateBusy(false);
    }
  };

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
          <div className={style.transparentBg ? "pointer-events-none opacity-45" : ""}>
            <ColorField label="Paper colour" value={style.bg} onChange={(v) => patch({ bg: v })} />
          </div>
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

        {/* saved brand templates */}
        <div className="mt-4 border-t border-line/60 pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-ink-dim">Saved templates</span>
            <button
              type="button"
              disabled={vaultLocked || templateBusy}
              onClick={openSaveForm}
              className="inline-flex min-h-[26px] items-center gap-1 rounded-full border-[1.5px] border-ink bg-ink px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-[0.04em] text-bg transition-colors hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus size={11} aria-hidden="true" /> Save style
            </button>
          </div>

          {vaultLocked ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface2/60 px-3 py-2 text-[11px] font-semibold text-ink-dim">
              <span className="flex items-center gap-1.5">
                <Lock size={12} className="shrink-0 text-accent2" aria-hidden="true" />
                Saved templates are locked — unlock your vault below to view or save them.
              </span>
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById("vault-unlock");
                  el?.scrollIntoView?.({ behavior: "smooth" });
                  el?.querySelector<HTMLInputElement>("input")?.focus();
                }}
                className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-accent2 underline underline-offset-2 hover:text-ink"
              >
                Unlock below
              </button>
            </div>
          ) : (
            <>
              {savingTemplate && (
                <form
                  className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-[10px] border-[1.5px] border-ink/25 bg-surface2/60 p-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveTemplate();
                  }}
                >
                  <input
                    ref={saveInputRef}
                    type="text"
                    value={draftName}
                    maxLength={TEMPLATE_NAME_MAX}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setSavingTemplate(false);
                        setDraftName("");
                      }
                    }}
                    placeholder="e.g. Run Apparel Tag"
                    aria-label="Template name"
                    className="min-w-[130px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-3 py-1 text-[12px] font-bold text-ink shadow-brutal-sm"
                  />
                  <button
                    type="submit"
                    disabled={!draftName.trim() || templateBusy}
                    className="min-h-[28px] rounded-full border-[1.5px] border-ink bg-ink px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-bg transition-colors hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavingTemplate(false);
                      setDraftName("");
                    }}
                    className="min-h-[28px] rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-dim transition-colors hover:border-ink hover:text-ink"
                  >
                    Cancel
                  </button>
                </form>
              )}

              {templates.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {templates.map((tpl) => {
                      const active = styleMatchesTemplate(style, tpl.style);
                      return (
                        <div
                          key={tpl.id}
                          className={`inline-flex max-w-full min-h-[28px] items-center rounded-full border-[1.5px] transition-[color,background-color,border-color,box-shadow] ${
                            active
                              ? "border-ink bg-ink text-bg shadow-brutal-accent"
                              : "border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
                          }`}
                        >
                          <button
                            type="button"
                            aria-pressed={active}
                            title={`Apply ${tpl.name}`}
                            onClick={() => onApplyTemplate?.(tpl)}
                            className="inline-flex min-w-0 items-center gap-1.5 py-1 pl-1.5 pr-1 text-[10.5px] font-extrabold"
                          >
                            <span
                              aria-hidden="true"
                              className={`h-4 w-4 shrink-0 rounded-full border ${
                                active ? "border-bg/40" : "border-ink/40"
                              }`}
                              style={{
                                background: `linear-gradient(135deg, ${tpl.style.fg} 50%, ${tpl.style.bg} 50%)`,
                              }}
                            />
                            {tpl.style.logo && (
                              <Camera
                                size={11}
                                aria-hidden="true"
                                className={`shrink-0 ${active ? "text-bg/80" : "text-ink-muted"}`}
                              />
                            )}
                            <span className="max-w-[140px] truncate">{tpl.name}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Edit ${tpl.name}`}
                            title={`Rename or update ${tpl.name}`}
                            onClick={() => startEditTemplate(tpl)}
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${
                              active
                                ? "text-bg/70 hover:bg-bg/15 hover:text-bg"
                                : "text-ink-muted hover:bg-ink/10 hover:text-ink"
                            }`}
                          >
                            <Pencil size={10.5} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${tpl.name}`}
                            title={`Delete ${tpl.name}`}
                            onClick={() => {
                              if (editingId === tpl.id) setEditingId(null);
                              void onDeleteTemplate?.(tpl.id);
                            }}
                            className={`mr-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${
                              active
                                ? "text-bg/70 hover:bg-bg/15 hover:text-bg"
                                : "text-ink-muted hover:bg-danger/10 hover:text-danger"
                            }`}
                          >
                            <Trash2 size={10.5} aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {editingTemplate && (
                    <form
                      className="mt-2 space-y-2 rounded-[10px] border-[1.5px] border-ink/25 bg-surface2/60 p-2.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleRenameTemplate();
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editName}
                          maxLength={TEMPLATE_NAME_MAX}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          aria-label={`Rename ${editingTemplate.name}`}
                          className="min-w-[130px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-3 py-1 text-[12px] font-bold text-ink shadow-brutal-sm"
                        />
                        <button
                          type="submit"
                          disabled={!editName.trim() || templateBusy}
                          className="min-h-[28px] rounded-full border-[1.5px] border-ink bg-ink px-3 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-bg transition-colors hover:bg-ink/90 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Rename
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <button
                          type="button"
                          disabled={templateBusy}
                          onClick={() => void handleUpdateTemplate()}
                          className="inline-flex min-h-[26px] items-center gap-1 rounded-full border border-ink/40 bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <RefreshCw size={10} aria-hidden="true" /> Update with current style
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[26px] rounded-full border border-line bg-surface px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.06em] text-ink-dim transition-colors hover:border-ink hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <p className="mt-1.5 text-[10.5px] font-medium text-ink-muted">
                    Applies colours, logo, frame &amp; print settings — keeps your content intact.
                  </p>
                </>
              ) : (
                !savingTemplate && (
                  <p className="text-[10.5px] font-medium text-ink-muted">
                    Save colours, logo, frame &amp; print settings to reuse in one click.
                  </p>
                )
              )}
            </>
          )}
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
          <div className="flex items-center justify-between gap-2">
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
              <span className="flex items-center gap-1.5">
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
              {style.frameStyle !== "none" && (
                <div className="mt-2.5">
                  <input
                    value={style.frameText}
                    maxLength={32}
                    onChange={(e) => patch({ frameText: e.target.value })}
                    aria-label="Frame caption text"
                    placeholder="SCAN ME"
                    className="w-full rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1.5 text-[12.5px] font-bold text-ink shadow-brutal-sm"
                  />
                  {sanitizePdfText(style.frameText).hadUnsupportedChars && (
                    <p className="mt-1.5 text-[10.5px] font-bold text-warn">
                      PDF captions use Latin-1 Helvetica — emoji/non-Latin characters appear in PNG/SVG only.
                    </p>
                  )}
                </div>
              )}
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
        <div className="mt-5">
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
        </div>
      </div>
    </IndustrialCard>
  );
}
