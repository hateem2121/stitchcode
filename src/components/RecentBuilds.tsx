import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, History, Lock, Pencil, Pin, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import { DEFAULT_STYLE, renderStyledSVG } from "../lib/style";
import { downloadBlob } from "../lib/qr";
import { decryptBackupJson, encryptBackupJson, PASSPHRASE_MIN } from "../lib/crypto";
import { MAX_IMPORT_BYTES, parseHistoryBackup } from "../lib/historyImport";
import {
  peekCachedThumbnail,
  setCachedThumbnail,
  touchCachedThumbnail,
} from "../lib/thumbCache";
import {
  formatHistoryType,
  getHistoryLabel,
  historySignature,
  HISTORY_LABEL_MAX_LENGTH,
  type HistoryItem,
} from "../lib/history";
import { Pill, Reveal, useToast } from "./ui";

const STRIP_ROOT_MARGIN = "200px 0px";
const CARD_ROOT_MARGIN = "0px 300px";

function timeAgo(ts: number): string {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/**
 * Renders a saved build exactly as it was made — including the merged logo —
 * by re-rasterising the stored mark. Defers work until `shouldRender` is true
 * (or a sanitized thumbnail is already cached in memory) so off-screen cards
 * incur zero SVG generation or DOMPurify cost.
 */
function HistoryThumb({
  item,
  shouldRender,
}: {
  item: HistoryItem;
  shouldRender: boolean;
}) {
  const sig = historySignature(item);
  const cachedSvg = peekCachedThumbnail(sig);
  const [rendered, setRendered] = useState<{ sig: string; svg: string } | null>(null);

  useEffect(() => {
    if (cachedSvg) {
      touchCachedThumbnail(sig);
      return;
    }
    if (!shouldRender) return;

    let live = true;
    (async () => {
      try {
        const mergedStyle = { ...DEFAULT_STYLE, ...item.style, margin: 2 };
        const svg = await renderStyledSVG(item.payload, mergedStyle, 128);
        const clean = sanitizeSvg(svg);
        if (clean) setCachedThumbnail(sig, clean);
        if (live) setRendered({ sig, svg: clean });
      } catch {
        if (live) setRendered({ sig, svg: "" });
      }
    })();
    return () => {
      live = false;
    };
  }, [cachedSvg, item.payload, item.style, shouldRender, sig]);

  const sanitizedThumb = cachedSvg ?? (rendered?.sig === sig ? rendered.svg : "");
  return (
    <div data-thumb-id={item.id} className="mx-auto flex h-36 w-32 items-center justify-center" aria-hidden="true">
      {sanitizedThumb ? (
        <div className="qr-live max-h-36 w-full [&>svg]:max-h-36 [&>svg]:w-auto [&>svg]:mx-auto" dangerouslySetInnerHTML={{ __html: sanitizedThumb }} />
      ) : (
        <div
          aria-hidden="true"
          data-thumb-placeholder="true"
          className="h-32 w-32 rounded-[6px] border border-dashed border-ink/15 bg-ink/[0.04]"
        />
      )}
    </div>
  );
}

type PendingFocusTarget =
  | { type: "rename"; id: string }
  | { type: "delete"; id: string }
  | { type: "restore"; id: string }
  | { type: "heading" }
  | { type: "empty" };

export interface RecentBuildsProps {
  history: HistoryItem[];
  onRestore: (item: HistoryItem) => void;
  onTogglePin: (id: string) => void;
  onRename: (id: string, nextLabel: string) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
  onImportHistory?: (items: HistoryItem[]) => void;
  hasPassphrase?: boolean;
  vaultUnavailable?: boolean;
}

export function RecentBuilds({
  history,
  onRestore,
  onTogglePin,
  onRename,
  onRemove,
  onClearAll,
  onImportHistory,
  hasPassphrase = false,
  vaultUnavailable = false,
}: RecentBuildsProps) {
  const toast = useToast();
  const hasIntersectionObserver = typeof IntersectionObserver === "function";
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState("");
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "pinned">("all");
  const [backupPromptOpen, setBackupPromptOpen] = useState(false);
  const [backupPass, setBackupPass] = useState("");
  const [pendingEncryptedRaw, setPendingEncryptedRaw] = useState<string | null>(null);
  const [decryptPass, setDecryptPass] = useState("");
  const [confirmDeletePinnedId, setConfirmDeletePinnedId] = useState<string | null>(null);
  const [, setNowTick] = useState(0);
  const [stripVisible, setStripVisible] = useState(!hasIntersectionObserver);
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(() => new Set());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const visibleIdsRef = useRef<ReadonlySet<string>>(visibleIds);
  const skipBlurCommitRef = useRef(false);
  const renameButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const deleteButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const restoreButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const emptyStateRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusRef = useRef<PendingFocusTarget | null>(null);

  const hasHistory = history.length > 0;

  /* Refresh relative timestamps every 60s so "just now" stays accurate */
  useEffect(() => {
    if (!hasHistory) return;
    const id = window.setInterval(() => setNowTick((t) => t + 1), 60_000);
    return () => window.clearInterval(id);
  }, [hasHistory]);

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    return history.filter((item) => {
      if (filterMode === "pinned" && !item.pinned) return false;
      if (!q) return true;
      const lbl = getHistoryLabel(item).toLowerCase();
      return (
        lbl.includes(q) ||
        item.payload.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    });
  }, [history, query, filterMode]);

  const scrollStripBy = (delta: number) => {
    stripRef.current?.scrollBy?.({ left: delta, behavior: "smooth" });
  };

  const downloadPlainBackupJson = () => {
    const blob = new Blob([JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), items: history }, null, 2)], {
      type: "application/json",
    });
    downloadBlob(blob, `stitchcode-builds-${new Date().toISOString().slice(0, 10)}.json`);
    setBackupPromptOpen(false);
    toast("success", "Plain-text JSON backup downloaded");
  };

  const downloadEncryptedBackupJson = async () => {
    const pass = backupPass.trim();
    if (pass.length < PASSPHRASE_MIN) {
      toast("error", `Enter a backup passphrase of at least ${PASSPHRASE_MIN} characters`);
      return;
    }
    try {
      const plain = JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), items: history });
      const encrypted = await encryptBackupJson(plain, pass);
      const blob = new Blob([encrypted], { type: "application/json" });
      downloadBlob(blob, `stitchcode-builds-encrypted-${new Date().toISOString().slice(0, 10)}.json`);
      setBackupPass("");
      setBackupPromptOpen(false);
      toast("success", "Encrypted backup downloaded — keep your passphrase safe");
    } catch {
      toast("error", "Couldn't encrypt backup — try again");
    }
  };

  const exportBackupJson = () => {
    if (hasPassphrase) {
      setBackupPromptOpen((o) => !o);
      return;
    }
    downloadPlainBackupJson();
  };

  const applyParsedBackup = (rawText: string) => {
    if (!onImportHistory) return;
    const result = parseHistoryBackup(rawText);
    if (!result.ok) {
      if (result.encrypted) {
        setPendingEncryptedRaw(rawText);
        toast("info", result.error);
      } else {
        toast("error", result.error);
      }
      return;
    }
    onImportHistory(result.items);
    if (result.skipped > 0) {
      toast("info", `Skipped ${result.skipped} malformed ${result.skipped === 1 ? "entry" : "entries"} in backup`);
    }
  };

  const handleImportFile = (file: File | undefined) => {
    if (!file || !onImportHistory) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast("error", "Backup file is too large — keep it under 10 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      applyParsedBackup(String(reader.result ?? ""));
    };
    reader.onerror = () => toast("error", "Couldn't read that backup file.");
    reader.readAsText(file);
  };

  const handleDecryptImport = async () => {
    if (!pendingEncryptedRaw) return;
    const pass = decryptPass.trim();
    if (!pass) return;
    try {
      const plain = await decryptBackupJson(pendingEncryptedRaw, pass);
      setPendingEncryptedRaw(null);
      setDecryptPass("");
      applyParsedBackup(plain);
    } catch {
      toast("error", "Wrong backup passphrase — couldn't unlock file");
    }
  };

  useEffect(() => {
    visibleIdsRef.current = visibleIds;
  }, [visibleIds]);

  // Stage 1: vertical visibility gate for the below-the-fold history strip.
  useEffect(() => {
    if (!hasHistory || stripVisible || !hasIntersectionObserver) return;
    const stripEl = stripRef.current;
    if (!stripEl) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          setStripVisible(true);
        }
      },
      { root: null, rootMargin: STRIP_ROOT_MARGIN },
    );
    io.observe(stripEl);
    return () => {
      io.disconnect();
    };
  }, [hasHistory, hasIntersectionObserver, stripVisible]);

  // Stage 2: horizontal visibility gate inside the overflow-x-auto strip.
  useEffect(() => {
    if (!hasHistory || !stripVisible || !hasIntersectionObserver) return;
    const stripEl = stripRef.current;
    if (!stripEl) return;

    const io = new IntersectionObserver(
      (entries) => {
        const newlyVisible: string[] = [];
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = (entry.target as HTMLElement).dataset.thumbId;
          if (id && !visibleIdsRef.current.has(id)) {
            newlyVisible.push(id);
          }
          io.unobserve(entry.target);
        }
        if (newlyVisible.length > 0) {
          setVisibleIds((prev) => {
            const next = new Set(prev);
            for (const id of newlyVisible) next.add(id);
            visibleIdsRef.current = next;
            return next;
          });
        }
      },
      { root: stripEl, rootMargin: CARD_ROOT_MARGIN },
    );

    const targets = stripEl.querySelectorAll<HTMLElement>("[data-thumb-id]");
    for (const target of targets) {
      const id = target.dataset.thumbId;
      if (id && !visibleIdsRef.current.has(id)) {
        io.observe(target);
      }
    }

    return () => {
      io.disconnect();
    };
  }, [filteredHistory, hasHistory, hasIntersectionObserver, history, stripVisible]);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  useLayoutEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;

    if (target.type === "rename" && editingId === target.id) {
      return;
    }

    pendingFocusRef.current = null;

    let element: HTMLElement | null = null;
    if (target.type === "rename") {
      element = renameButtonRefs.current.get(target.id) ?? null;
    } else if (target.type === "delete") {
      element =
        deleteButtonRefs.current.get(target.id) ??
        restoreButtonRefs.current.get(target.id) ??
        null;
    } else if (target.type === "restore") {
      element = restoreButtonRefs.current.get(target.id) ?? null;
    } else if (target.type === "empty") {
      element = emptyStateRef.current;
    } else if (target.type === "heading") {
      element = headingRef.current;
    }

    if (!element?.isConnected) {
      element = headingRef.current?.isConnected
        ? headingRef.current
        : emptyStateRef.current?.isConnected
          ? emptyStateRef.current
          : null;
    }

    element?.focus();
  }, [history, editingId]);

  const startRename = (item: HistoryItem) => {
    skipBlurCommitRef.current = false;
    setEditingId(item.id);
    setDraftLabel(getHistoryLabel(item));
  };

  const commitRename = (id: string, restoreFocus = false) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      return;
    }
    if (restoreFocus) {
      skipBlurCommitRef.current = true;
      pendingFocusRef.current = { type: "rename", id };
    }
    onRename(id, draftLabel);
    setEditingId(null);
  };

  const cancelRename = (id: string) => {
    skipBlurCommitRef.current = true;
    pendingFocusRef.current = { type: "rename", id };
    setEditingId(null);
  };

  const handleRemove = (id: string) => {
    const target = history.find((item) => item.id === id);
    if (target?.pinned && confirmDeletePinnedId !== id) {
      setConfirmDeletePinnedId(id);
      return;
    }
    setConfirmDeletePinnedId(null);
    const index = history.findIndex((item) => item.id === id);
    if (history.length <= 1) {
      pendingFocusRef.current = { type: "empty" };
    } else if (index !== -1) {
      const neighbor = history[index + 1] ?? history[index - 1];
      pendingFocusRef.current = neighbor
        ? { type: "delete", id: neighbor.id }
        : { type: "heading" };
    } else {
      pendingFocusRef.current = { type: "heading" };
    }
    onRemove(id);
  };

  const handleClearAll = () => {
    const pinnedItems = history.filter((item) => item.pinned);
    if (pinnedItems.length === 0) {
      pendingFocusRef.current = { type: "empty" };
    } else if (pinnedItems.length < history.length) {
      pendingFocusRef.current = { type: "restore", id: pinnedItems[0].id };
    }
    onClearAll();
  };

  if (history.length === 0) {
    return (
      <Reveal className="mt-10">
        <div
          ref={emptyStateRef}
          tabIndex={-1}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-[1.5px] border-dashed border-line bg-surface2/40 px-5 py-4"
        >
          <div className="flex items-center gap-3">
            <History size={16} className="shrink-0 text-accent2" aria-hidden="true" />
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted">
              {vaultUnavailable
                ? "Private mode detected — builds stay in this tab until closed"
                : "Your builds will land here — autosaved on this device only"}
            </p>
          </div>
          {onImportHistory && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                aria-label="Import builds JSON backup"
                className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase text-ink shadow-brutal-sm hover:bg-surface2 lg:min-h-[34px]"
              >
                <Upload size={13} aria-hidden="true" /> Import backup
              </button>
              <input
                ref={importFileRef}
                id="history-import-file-empty"
                name="historyImportFile"
                type="file"
                accept="application/json,.json"
                aria-label="Import builds JSON file"
                className="hidden"
                onChange={(e) => {
                  handleImportFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          )}
        </div>
        {pendingEncryptedRaw && (
          <form
            className="mt-3 flex flex-wrap items-center gap-2 rounded-[12px] border-[1.5px] border-ink bg-surface p-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              void handleDecryptImport();
            }}
          >
            <Lock size={14} className="shrink-0 text-accent2" aria-hidden="true" />
            <input
              type="password"
              value={decryptPass}
              onChange={(e) => setDecryptPass(e.target.value)}
              placeholder="Enter backup passphrase"
              aria-label="Encrypted backup passphrase"
              className="min-h-[44px] flex-1 rounded-full border-[1.5px] border-ink bg-surface2 px-3.5 text-[12.5px] font-semibold text-ink lg:min-h-[34px]"
            />
            <button
              type="submit"
              className="min-h-[44px] cursor-pointer rounded-full border-[1.5px] border-ink bg-active-bg px-4 font-mono text-[11px] font-bold uppercase text-active-ink lg:min-h-[34px]"
            >
              Unlock &amp; Import
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingEncryptedRaw(null);
                setDecryptPass("");
              }}
              className="min-h-[44px] cursor-pointer rounded-full border border-line px-3 font-mono text-[11px] font-bold text-ink-dim lg:min-h-[34px]"
            >
              Cancel
            </button>
          </form>
        )}
      </Reveal>
    );
  }

  const pinnedCount = history.reduce((count, item) => count + (item.pinned ? 1 : 0), 0);

  return (
    <Reveal className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="flex items-center gap-2 font-display text-[17px] font-black tracking-tight text-ink"
          >
            <History size={16} className="text-accent2" aria-hidden="true" /> Recent builds
            <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border border-line bg-surface2 px-2 font-mono text-[10.5px] font-bold text-ink">
              {history.length}
            </span>
          </h2>
          {pinnedCount > 0 && (
            <button
              type="button"
              aria-pressed={filterMode === "pinned"}
              onClick={() => setFilterMode((m) => (m === "pinned" ? "all" : "pinned"))}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 font-mono text-[10.5px] font-semibold transition-colors ${
                filterMode === "pinned"
                  ? "border-ink bg-active-bg text-active-ink"
                  : "border-line bg-surface text-ink-dim hover:border-ink"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
              {pinnedCount} pinned
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {history.length > 2 && (
            <div className="relative flex items-center">
              <Search size={12} aria-hidden="true" className="pointer-events-none absolute left-2.5 text-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search recent builds"
                placeholder="Filter builds…"
                className="h-8 w-36 rounded-full border-[1.5px] border-line bg-surface pl-7 pr-3 text-[11.5px] font-semibold text-ink placeholder:text-ink-muted focus:border-ink sm:w-44"
              />
            </div>
          )}
          <div className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              aria-label="Scroll recent builds left"
              onClick={() => scrollStripBy(-280)}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
            >
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Scroll recent builds right"
              onClick={() => scrollStripBy(280)}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink-dim hover:border-ink hover:text-ink"
            >
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            onClick={exportBackupJson}
            title="Export saved builds backup as JSON"
            aria-label="Export builds JSON backup"
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-2.5 font-mono text-[10px] font-bold uppercase text-ink-dim hover:border-ink hover:text-ink"
          >
            <Download size={11} aria-hidden="true" /> Backup
          </button>
          {onImportHistory && (
            <>
              <button
                type="button"
                onClick={() => importFileRef.current?.click()}
                title="Import builds JSON backup"
                aria-label="Import builds JSON backup"
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-2.5 font-mono text-[10px] font-bold uppercase text-ink-dim hover:border-ink hover:text-ink"
              >
                <Upload size={11} aria-hidden="true" /> Import
              </button>
              <input
                ref={importFileRef}
                id="history-import-file"
                name="historyImportFile"
                type="file"
                accept="application/json,.json"
                aria-label="Import builds JSON file"
                className="hidden"
                onChange={(e) => {
                  handleImportFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <Pill
            variant="ghost"
            className="px-3.5! py-1.5! text-[10.5px]!"
            onClick={handleClearAll}
          >
            <Trash2 size={12} aria-hidden="true" />{" "}
            {pinnedCount > 0 ? "Clear unpinned" : "Clear all"}
          </Pill>
        </div>
      </div>

      {backupPromptOpen && (
        <div
          role="region"
          aria-label="Backup security choice"
          className="mb-3 rounded-[12px] border-[1.5px] border-warn/60 bg-warn/10 p-3.5"
        >
          <p className="text-[12.5px] font-bold text-ink">
            Your history is passphrase-protected. A regular JSON backup saves Wi-Fi passwords in readable plain text.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={backupPass}
              onChange={(e) => setBackupPass(e.target.value)}
              placeholder={`Backup passphrase (${PASSPHRASE_MIN}+ chars)`}
              aria-label="Passphrase for encrypted backup"
              className="min-h-[44px] min-w-[200px] flex-1 rounded-full border-[1.5px] border-ink bg-surface px-3.5 text-[12.5px] font-semibold text-ink lg:min-h-[34px]"
            />
            <button
              type="button"
              onClick={() => void downloadEncryptedBackupJson()}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-active-bg px-3.5 font-mono text-[11px] font-bold uppercase text-active-ink lg:min-h-[34px]"
            >
              <Lock size={12} aria-hidden="true" /> Encrypted backup
            </button>
            <button
              type="button"
              onClick={downloadPlainBackupJson}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1 rounded-full border border-ink/50 bg-surface px-3.5 font-mono text-[11px] font-bold uppercase text-ink lg:min-h-[34px]"
            >
              Plain JSON anyway
            </button>
            <button
              type="button"
              onClick={() => setBackupPromptOpen(false)}
              className="min-h-[44px] cursor-pointer rounded-full px-2.5 font-mono text-[11px] font-bold text-ink-dim lg:min-h-[34px]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pendingEncryptedRaw && (
        <form
          className="mb-3 flex flex-wrap items-center gap-2 rounded-[12px] border-[1.5px] border-ink bg-surface p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            void handleDecryptImport();
          }}
        >
          <Lock size={14} className="shrink-0 text-accent2" aria-hidden="true" />
          <input
            type="password"
            value={decryptPass}
            onChange={(e) => setDecryptPass(e.target.value)}
            placeholder="Enter backup passphrase"
            aria-label="Encrypted backup passphrase"
            className="min-h-[44px] flex-1 rounded-full border-[1.5px] border-ink bg-surface2 px-3.5 text-[12.5px] font-semibold text-ink lg:min-h-[34px]"
          />
          <button
            type="submit"
            className="min-h-[44px] cursor-pointer rounded-full border-[1.5px] border-ink bg-active-bg px-4 font-mono text-[11px] font-bold uppercase text-active-ink lg:min-h-[34px]"
          >
            Unlock &amp; Import
          </button>
          <button
            type="button"
            onClick={() => {
              setPendingEncryptedRaw(null);
              setDecryptPass("");
            }}
            className="min-h-[44px] cursor-pointer rounded-full border border-line px-3 font-mono text-[11px] font-bold text-ink-dim lg:min-h-[34px]"
          >
            Cancel
          </button>
        </form>
      )}

      {filteredHistory.length === 0 ? (
        <div
          data-testid="recent-builds-no-matches"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-[1.5px] border-dashed border-line bg-surface2/40 px-5 py-4"
        >
          <p className="text-[12.5px] font-bold text-ink-muted">
            No matching builds{query.trim() ? ` for "${query.trim()}"` : ""}.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setFilterMode("all");
            }}
            className="min-h-[44px] cursor-pointer rounded-full border-[1.5px] border-ink bg-surface px-3.5 py-1 text-[12px] font-extrabold text-ink hover:bg-surface2 lg:min-h-[32px]"
          >
            Clear filter
          </button>
        </div>
      ) : (
      <div ref={stripRef} className="flex gap-4 overflow-x-auto py-2">
        {filteredHistory.map((item) => {
          const fullLabel = getHistoryLabel(item);
          const displayLabel = fullLabel.replace(/^https?:\/\//i, "");
          const typeLabel = formatHistoryType(item.type);
          const isEditing = editingId === item.id;
          const isPinned = Boolean(item.pinned);
          const confirmingPinnedDelete = confirmDeletePinnedId === item.id;
          const shouldRender = !hasIntersectionObserver || (stripVisible && visibleIds.has(item.id));

          return (
            <article
              key={item.id}
              data-pinned={isPinned ? "true" : "false"}
              className="group relative flex w-[248px] shrink-0 flex-col overflow-hidden rounded-[12px] border-[1.5px] border-ink bg-surface shadow-brutal-sm transition-transform hover:-translate-y-1 sm:w-[258px]"
            >
              {/* Top QR preview with sibling Pin toggle so buttons never nest */}
              <div className="relative">
                <button
                  ref={(el) => {
                    if (el) {
                      restoreButtonRefs.current.set(item.id, el);
                    } else {
                      restoreButtonRefs.current.delete(item.id);
                    }
                  }}
                  type="button"
                  onClick={() => onRestore(item)}
                  title="Restore this build"
                  aria-label={`Restore ${displayLabel} (${typeLabel})`}
                  className={`block w-full cursor-pointer px-4 pb-3 pt-4 text-left ${
                    item.style.transparentBg ? "bg-checkerboard-sm" : ""
                  }`}
                  style={item.style.transparentBg ? undefined : { background: item.style.bg }}
                >
                  <HistoryThumb item={item} shouldRender={shouldRender} />
                </button>

                <button
                  type="button"
                  onClick={() => onTogglePin(item.id)}
                  aria-pressed={isPinned}
                  aria-label={`${isPinned ? "Unpin" : "Pin"} ${displayLabel} (${typeLabel})`}
                  title={isPinned ? "Unpin build" : "Pin build"}
                  className={`absolute right-2.5 top-2.5 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-[1.5px] border-ink transition-colors ${
                    isPinned
                      ? "bg-accent text-accent-ink shadow-brutal-sm hover:brightness-95"
                      : "bg-surface text-ink hover:bg-surface2"
                  }`}
                >
                  <Pin
                    size={13}
                    aria-hidden="true"
                    fill={isPinned ? "currentColor" : "none"}
                  />
                </button>

                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <span className="flex items-center gap-1 rounded-full bg-ink px-2.5 py-0.5 font-mono text-micro font-bold uppercase text-bg">
                    <RotateCcw size={9} /> restore
                  </span>
                </span>
              </div>

              {/* Card footer: editable primary label + metadata + delete */}
              <div className="flex flex-1 flex-col justify-between gap-1.5 border-t-[1.5px] border-line bg-surface2/80 px-3.5 py-2.5">
                <div className="flex min-h-[24px] items-center gap-1.5">
                  {isEditing ? (
                    <input
                      ref={inputRef}
                      type="text"
                      value={draftLabel}
                      maxLength={HISTORY_LABEL_MAX_LENGTH}
                      onChange={(e) => setDraftLabel(e.target.value)}
                      onBlur={() => commitRename(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitRename(item.id, true);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          cancelRename(item.id);
                        }
                      }}
                      aria-label={`Edit name for ${displayLabel} (${typeLabel})`}
                      className="h-6 w-full rounded border-[1.5px] border-ink bg-surface px-1.5 text-[12.5px] font-bold text-ink focus-visible:outline-2 focus-visible:outline-accent2"
                    />
                  ) : (
                    <>
                      <span
                        title={fullLabel}
                        onDoubleClick={() => startRename(item)}
                        className="min-w-0 truncate text-[13px] font-bold text-ink"
                      >
                        {displayLabel}
                      </span>
                      <button
                        ref={(el) => {
                          if (el) {
                            renameButtonRefs.current.set(item.id, el);
                          } else {
                            renameButtonRefs.current.delete(item.id);
                          }
                        }}
                        type="button"
                        onClick={() => startRename(item)}
                        aria-label={`Rename ${displayLabel} (${typeLabel})`}
                        title="Rename build"
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink"
                      >
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-micro font-bold uppercase tracking-[0.08em] text-ink-dim">
                    {typeLabel} · {timeAgo(item.ts)}
                  </span>
                  {confirmingPinnedDelete ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        className="min-h-[30px] cursor-pointer rounded-full border border-danger bg-danger px-2 font-mono text-[10.5px] font-bold uppercase text-white"
                      >
                        Delete pin
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePinnedId(null)}
                        className="min-h-[30px] cursor-pointer rounded-full border border-line bg-surface px-2 font-mono text-[10.5px] font-bold text-ink-dim"
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <button
                      ref={(el) => {
                        if (el) {
                          deleteButtonRefs.current.set(item.id, el);
                        } else {
                          deleteButtonRefs.current.delete(item.id);
                        }
                      }}
                      type="button"
                      onClick={() => handleRemove(item.id)}
                      aria-label={`Delete ${displayLabel} (${typeLabel})`}
                      title={isPinned ? "Delete pinned build" : "Delete build"}
                      className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger lg:h-7 lg:w-7"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      )}
    </Reveal>
  );
}
