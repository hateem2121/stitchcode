import { useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Link as LinkIcon,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Trash2,
  Type as TypeIcon,
  Upload,
  Wifi,
  Contact,
  X,
} from "lucide-react";
import { QR_TYPE_META, type QRType } from "../lib/payloads";
import { buildSampleCsv } from "../lib/csv";
import {
  BULK_MAX_ROWS,
  getColumnSpecsForType,
  getRowPrimaryValue,
  type BulkColumnMap,
  type BulkFieldKey,
  type BulkInputSource,
  type BulkRowValidated,
} from "../lib/bulk";
import { downloadBlob } from "../lib/qr";
import { Tele, useToast } from "./ui";

const TYPE_ICONS: Record<QRType, typeof LinkIcon> = {
  url: LinkIcon,
  text: TypeIcon,
  wifi: Wifi,
  vcard: Contact,
  email: Mail,
  sms: MessageSquare,
  phone: Phone,
};

const ORDER: QRType[] = ["url", "text", "wifi", "vcard", "email", "sms", "phone"];

const PASTE_PLACEHOLDERS: Record<QRType, string> = {
  url: "https://example.com/badge-1\nhttps://example.com/badge-2\nhttps://example.com/badge-3",
  text: "Table 01 — Welcome!\nTable 02 — Workshop notes\nTable 03 — Front desk",
  wifi: "Studio-Guest\nWorkshop-Lab",
  vcard: "Ada Lovelace\nGrace Hopper",
  email: "ada@studio.co\ngrace@studio.co",
  sms: "+44 7700 900123\n+44 7700 900456",
  phone: "+44 20 7946 0001\n+44 20 7946 0002",
};

const SAMPLE_PASTE: Record<QRType, string> = {
  url: [
    "https://example.com/sku/tee-alpine-s",
    "https://example.com/sku/tee-alpine-m",
    "https://example.com/sku/tee-alpine-l",
    "https://example.com/sku/hoodie-lagoon-m",
  ].join("\n"),
  text: [
    "Pack #01 — Cotton tote",
    "Pack #02 — Kraft gift box",
    "Pack #03 — Studio sticker sheet",
  ].join("\n"),
  wifi: "Studio-Guest\nPrint-Lab",
  vcard: "Ada Lovelace\nGrace Hopper",
  email: "print@studio.co\nsupport@studio.co",
  sms: "+44 7700 900123\n+44 7700 900456",
  phone: "+44 20 7946 0001\n+44 20 7946 0002",
};

export interface BulkPanelProps {
  bulkType: QRType;
  onChangeBulkType: (t: QRType) => void;
  source: BulkInputSource;
  onChangeSource: (s: BulkInputSource) => void;
  pasteText: string;
  onChangePasteText: (text: string) => void;
  csvFileName: string | null;
  csvHeaders: string[];
  csvHasHeader: boolean;
  onToggleCsvHeader: (hasHeader: boolean) => void;
  colMap: BulkColumnMap;
  onChangeColMap: (key: BulkFieldKey, colIdx: number | null) => void;
  onUploadCsvFile: (fileName: string, content: string) => void;
  onClearBulk: () => void;
  rows: BulkRowValidated[];
  totalInputCount: number;
  truncatedCount: number;
  activeRowId: string | null;
  onSelectRow: (id: string) => void;
  onToggleSkipRow: (id: string) => void;
  onEditRow: (id: string, primaryValue: string, label: string) => void;
}

export function BulkPanel({
  bulkType,
  onChangeBulkType,
  source,
  onChangeSource,
  pasteText,
  onChangePasteText,
  csvFileName,
  csvHeaders,
  csvHasHeader,
  onToggleCsvHeader,
  colMap,
  onChangeColMap,
  onUploadCsvFile,
  onClearBulk,
  rows,
  totalInputCount,
  truncatedCount,
  activeRowId,
  onSelectRow,
  onToggleSkipRow,
  onEditRow,
}: BulkPanelProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pasteId = useId();
  const [dragging, setDragging] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editLabel, setEditLabel] = useState("");

  const validCount = rows.filter((r) => r.valid && !r.skipped).length;
  const errorCount = rows.filter((r) => !r.valid && !r.skipped).length;
  const skippedCount = rows.filter((r) => r.skipped).length;

  const columnSpecs = getColumnSpecsForType(bulkType);

  const readCsvFile = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      onUploadCsvFile(file.name, text);
      toast("success", `Loaded ${file.name}`);
    };
    reader.onerror = () => {
      toast("error", "Couldn't read that CSV file — try again");
    };
    reader.readAsText(file);
  };

  const onDownloadSample = () => {
    const csv = buildSampleCsv(bulkType);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    downloadBlob(blob, `stitchcode-sample-${bulkType}.csv`);
    toast("success", `Sample ${QR_TYPE_META[bulkType].short.toLowerCase()} CSV downloaded`);
  };

  const startEdit = (row: BulkRowValidated) => {
    setEditingId(row.id);
    setEditValue(getRowPrimaryValue(bulkType, row.forms));
    setEditLabel(row.label);
  };

  const commitEdit = () => {
    if (!editingId) return;
    onEditRow(editingId, editValue, editLabel);
    setEditingId(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  return (
    <div className="space-y-4">
      {/* QR type selector for batch */}
      <span id="bulk-type-label" className="sr-only">
        Batch QR code type
      </span>
      <div
        role="radiogroup"
        aria-labelledby="bulk-type-label"
        className="grid grid-cols-4 gap-1.5 sm:grid-cols-7"
      >
        {ORDER.map((t) => {
          const Ico = TYPE_ICONS[t];
          const active = bulkType === t;
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChangeBulkType(t)}
              className={`group flex flex-col items-center gap-1 rounded-[10px] border-[1.5px] px-1 py-2 transition-all ${
                active
                  ? "border-ink bg-ink text-bg shadow-brutal-accent"
                  : "border-line bg-surface2/60 text-ink-muted hover:border-ink hover:text-ink"
              }`}
            >
              <Ico size={15} />
              <span className="text-[9px] font-extrabold uppercase tracking-[0.06em]">
                {QR_TYPE_META[t].short}
              </span>
            </button>
          );
        })}
      </div>

      {/* Input source switcher + sample template download */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id="bulk-source-label" className="sr-only">
          Bulk input method
        </span>
        <div
          role="radiogroup"
          aria-labelledby="bulk-source-label"
          className="inline-flex rounded-full border-[1.5px] border-ink bg-surface2 p-1"
        >
          <button
            type="button"
            role="radio"
            aria-checked={source === "paste"}
            onClick={() => onChangeSource("paste")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.05em] transition-colors ${
              source === "paste" ? "bg-ink text-bg" : "text-ink-dim hover:text-ink"
            }`}
          >
            <ClipboardList size={12} /> Paste list
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={source === "csv"}
            onClick={() => onChangeSource("csv")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.05em] transition-colors ${
              source === "csv" ? "bg-ink text-bg" : "text-ink-dim hover:text-ink"
            }`}
          >
            <FileSpreadsheet size={12} /> Upload CSV
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDownloadSample}
            className="inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-line bg-surface px-3 py-1 text-[10.5px] font-extrabold text-ink-dim transition-all hover:border-ink hover:text-ink hover:shadow-brutal-sm"
          >
            <Download size={12} /> Sample CSV
          </button>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={onClearBulk}
              className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-line bg-surface px-2.5 py-1 text-[10.5px] font-extrabold text-ink-muted transition-colors hover:border-danger hover:text-danger"
            >
              <Trash2 size={11} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Paste list input */}
      {source === "paste" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={pasteId} className="text-[12px] font-bold text-ink-dim">
              One {QR_TYPE_META[bulkType].label.toLowerCase()} per line (up to {BULK_MAX_ROWS})
            </label>
            <button
              type="button"
              onClick={() => onChangePasteText(SAMPLE_PASTE[bulkType])}
              className="font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-accent2 underline-offset-2 hover:underline"
            >
              Load sample list
            </button>
          </div>
          <textarea
            id={pasteId}
            value={pasteText}
            onChange={(e) => onChangePasteText(e.target.value)}
            placeholder={PASTE_PLACEHOLDERS[bulkType]}
            rows={5}
            spellCheck={false}
            className="w-full resize-y rounded-[12px] border-[1.5px] border-ink bg-surface px-4 py-2.5 font-mono text-[12px] font-semibold leading-relaxed text-ink placeholder:text-ink-muted/60 shadow-brutal-sm transition-shadow focus:shadow-brutal focus:outline-none"
          />
        </div>
      )}

      {/* CSV upload dropzone + column mapper */}
      {source === "csv" && (
        <div className="space-y-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) readCsvFile(file);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed px-4 py-5 text-center transition-colors ${
              dragging
                ? "border-accent bg-accent/10"
                : "border-ink/40 bg-surface2/50 hover:border-ink"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload CSV file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) readCsvFile(file);
                e.target.value = "";
              }}
            />
            <Upload size={20} className="text-accent2" />
            <p className="text-[12.5px] font-bold text-ink">
              {csvFileName ? (
                <>
                  Loaded <span className="font-mono text-accent2">{csvFileName}</span>
                </>
              ) : (
                "Drop a .csv file here, or browse from your device"
              )}
            </p>
            <p className="text-[11px] font-medium text-ink-muted">
              Parsed 100% locally in your browser — nothing is uploaded. Up to {BULK_MAX_ROWS} rows.
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-1 inline-flex items-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-4 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.06em] text-ink shadow-brutal-sm transition-transform hover:scale-[1.03] active:scale-95"
            >
              <FileSpreadsheet size={13} /> {csvFileName ? "Choose another CSV" : "Choose CSV file"}
            </button>
          </div>

          {/* Column mapping controls when a CSV is loaded */}
          {csvHeaders.length > 0 && (
            <div className="rounded-[12px] border-[1.5px] border-line bg-surface2/50 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
                  Map CSV columns
                </span>
                <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-bold text-ink-dim">
                  <input
                    type="checkbox"
                    checked={csvHasHeader}
                    onChange={(e) => onToggleCsvHeader(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--t-accent)]"
                  />
                  First row is header
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {columnSpecs.map((spec) => {
                  const val = colMap[spec.key];
                  return (
                    <label key={spec.key} className="block">
                      <span className="mb-1 block text-[11px] font-bold text-ink-dim">
                        {spec.label}
                        {spec.required && <span className="ml-0.5 text-danger">*</span>}
                      </span>
                      <select
                        aria-label={spec.label}
                        value={val == null ? "" : String(val)}
                        onChange={(e) => {
                          const next = e.target.value === "" ? null : Number(e.target.value);
                          onChangeColMap(spec.key, next);
                        }}
                        className="w-full rounded-full border-[1.5px] border-ink bg-surface px-3 py-1.5 text-[12px] font-bold text-ink shadow-brutal-sm focus:outline-none"
                      >
                        {!spec.required && <option value="">— None —</option>}
                        {csvHeaders.map((h, idx) => (
                          <option key={`${h}-${idx}`} value={String(idx)}>
                            {h} (col {idx + 1})
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Soft cap truncation notice */}
      {truncatedCount > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-warn/60 bg-warn/10 px-3.5 py-2.5 text-[12px] font-bold text-warn"
        >
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            Showing the first {BULK_MAX_ROWS} of {totalInputCount} rows ({truncatedCount} omitted) to
            keep browser memory safe during high-resolution export.
          </span>
        </div>
      )}

      {/* Scrollable row validation & preview selector list */}
      {rows.length > 0 && (
        <div className="overflow-hidden rounded-[12px] border-[1.5px] border-ink bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/70 px-3.5 py-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
              Batch items ({rows.length}) · click a row to proof
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Tele tone="ok">
                <CheckCircle2 size={10} /> {validCount} valid
              </Tele>
              {errorCount > 0 && (
                <Tele tone="danger">
                  <AlertTriangle size={10} /> {errorCount} {errorCount === 1 ? "error" : "errors"}
                </Tele>
              )}
              {skippedCount > 0 && <Tele tone="neutral">{skippedCount} skipped</Tele>}
            </div>
          </div>

          <ul
            aria-label="Bulk QR rows"
            className="max-h-[280px] divide-y divide-line-soft overflow-y-auto"
          >
            {rows.map((row) => {
              const isSelected = row.id === activeRowId;
              const isEditing = row.id === editingId;
              const primaryDisplay = getRowPrimaryValue(bulkType, row.forms) || row.payload || "—";

              return (
                <li
                  key={row.id}
                  className={`transition-colors ${
                    isSelected
                      ? "bg-accent/15"
                      : row.skipped
                        ? "bg-surface2/40 opacity-60"
                        : !row.valid
                          ? "bg-danger/5"
                          : "hover:bg-surface2/60"
                  }`}
                >
                  {isEditing ? (
                    <div className="flex flex-col gap-2 px-3.5 py-2.5">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          aria-label={`Edit row ${row.rowNumber} value`}
                          placeholder="Value"
                          autoFocus
                          className="rounded-full border-[1.5px] border-ink bg-surface px-3 py-1 text-[12px] font-semibold text-ink focus:outline-none"
                        />
                        <input
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          aria-label={`Edit row ${row.rowNumber} filename`}
                          placeholder="Filename / label (optional)"
                          className="rounded-full border-[1.5px] border-line bg-surface px-3 py-1 text-[12px] font-semibold text-ink focus:border-ink focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[10.5px] font-bold text-ink-dim hover:border-ink hover:text-ink"
                        >
                          <X size={11} /> Cancel
                        </button>
                        <button
                          type="button"
                          onClick={commitEdit}
                          className="inline-flex items-center gap-1 rounded-full border-[1.5px] border-ink bg-ink px-3 py-1 text-[10.5px] font-extrabold text-bg"
                        >
                          <Check size={11} /> Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5 px-3.5 py-2">
                      <button
                        type="button"
                        onClick={() => onSelectRow(row.id)}
                        aria-current={isSelected ? "true" : undefined}
                        className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                      >
                        <span className="mt-0.5 w-7 shrink-0 font-mono text-[10.5px] font-bold text-ink-muted">
                          #{row.rowNumber}
                        </span>
                        <span
                          className={`mt-0.5 inline-flex w-[52px] shrink-0 items-center justify-center rounded-full border px-1.5 py-[1px] font-mono text-[9px] font-bold uppercase tracking-[0.08em] ${
                            row.skipped
                              ? "border-line bg-surface2 text-ink-muted"
                              : row.valid
                                ? "border-ok/50 bg-ok/10 text-ok"
                                : "border-danger/50 bg-danger/10 text-danger"
                          }`}
                        >
                          {row.skipped ? "skip" : row.valid ? "valid" : "error"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="truncate font-mono text-[12px] font-bold text-ink">
                              {primaryDisplay}
                            </span>
                            {row.label && (
                              <span className="truncate rounded bg-surface2 px-1.5 py-[1px] font-mono text-[10px] font-bold text-ink-dim">
                                {row.label}
                              </span>
                            )}
                          </div>
                          {!row.valid && !row.skipped && row.errors.length > 0 && (
                            <p className="mt-0.5 text-[11px] font-bold text-danger">
                              {row.errors[0]}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => startEdit(row)}
                          title={`Edit row ${row.rowNumber}`}
                          aria-label={`Edit row ${row.rowNumber}`}
                          className="rounded-full p-1 text-ink-muted transition-colors hover:bg-surface2 hover:text-ink"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSkipRow(row.id)}
                          title={row.skipped ? `Include row ${row.rowNumber}` : `Skip row ${row.rowNumber}`}
                          aria-label={row.skipped ? `Include row ${row.rowNumber}` : `Skip row ${row.rowNumber}`}
                          className="rounded-full p-1 text-ink-muted transition-colors hover:bg-surface2 hover:text-ink"
                        >
                          {row.skipped ? <Eye size={12} /> : <EyeOff size={12} />}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
