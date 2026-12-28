import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  FileSpreadsheet,
  Upload,
  Sparkles,
  Download,
  CircleX,
  CircleCheck,
  TriangleAlert,
  Archive,
} from "lucide-react";
import { csvCell } from "../lib/batchShared";
import {
  BATCH_MAX_ROWS,
  autoDetectBatchMapping,
  generateBatchZip,
  isSameBatchPreview,
  parseBatchTable,
  resolveBatchSampleRow,
  type BatchFormat,
  type BatchMapping,
  type BatchPreviewSnapshot,
  type BatchRowResult,
} from "../lib/batch";
import { suggestCleanGs1Domain, validateGs1Domain } from "../lib/payloads";
import { downloadBlob } from "../lib/qr";
import {
  clampPrintWidthMm,
  MAX_PRINT_WIDTH_MM,
  MIN_PRINT_WIDTH_MM,
  type StyleState,
} from "../lib/style";
import { ClampedNumberInput, IndustrialCard, Pill, Seg, SelectField, Tele, TextInput, useToast } from "./ui";

const DEMO_CSV = [
  "sku,url,caption",
  "TEE-BLK-S,https://example.com/tag/TEE-BLK-S,SCAN FOR CARE",
  "TEE-BLK-M,https://example.com/tag/TEE-BLK-M,SCAN FOR CARE",
  "HOODIE-OLV-L,https://example.com/tag/HOODIE-OLV-L,AUTHENTICITY",
].join("\n");

const DEMO_GS1_CSV = [
  "gtin,variant,lot,serial,expiry,caption",
  "9506000134352,AW26,LOT42,SN0001,2027-12-31,SCAN HANGTAG",
  "9506000134352,AW26,LOT42,SN0002,2028-02-29,SCAN HANGTAG",
  "9506000134352,AW26,LOT42,SN0003,2028-06-30,SCAN HANGTAG",
].join("\n");

export function BatchPanel({
  style,
  setStyle,
  rawText: controlledRawText,
  onRawTextChange,
  sampleRowIndex = 0,
  onSampleRowIndexChange,
  onPreviewChange,
}: {
  style: StyleState;
  setStyle?: (fn: (s: StyleState) => StyleState) => void;
  /** Optional controlled CSV buffer lifted into Workbench so Single <-> Batch never loses CSV state */
  rawText?: string;
  onRawTextChange?: (next: string) => void;
  sampleRowIndex?: number;
  onSampleRowIndexChange?: (index: number) => void;
  onPreviewChange?: (preview: BatchPreviewSnapshot) => void;
}) {
  const toast = useToast();
  const payloadModeId = useId();
  const exportFormatId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastEmittedPreviewRef = useRef<BatchPreviewSnapshot | null>(null);

  const [localRawText, setLocalRawText] = useState("");
  const rawText = controlledRawText ?? localRawText;
  const setRawText = (next: string) => {
    if (onRawTextChange) onRawTextChange(next);
    else setLocalRawText(next);
  };

  const [dragging, setDragging] = useState(false);
  const [hasHeader, setHasHeader] = useState(true);
  const [mode, setMode] = useState<"raw" | "gs1">("raw");
  const [payloadCol, setPayloadCol] = useState(1);
  const [filenameCol, setFilenameCol] = useState<string>("0");
  const [captionCol, setCaptionCol] = useState<string>("none");
  const [gs1Domain, setGs1Domain] = useState("id.example.com");
  const [gs1GtinCol, setGs1GtinCol] = useState(0);
  const [gs1CpvCol, setGs1CpvCol] = useState<string>("none");
  const [gs1LotCol, setGs1LotCol] = useState<string>("1");
  const [gs1SerialCol, setGs1SerialCol] = useState<string>("2");
  const [gs1ExpiryCol, setGs1ExpiryCol] = useState<string>("none");
  const [format, setFormat] = useState<BatchFormat>("svg");
  const [verifyDecode, setVerifyDecode] = useState(true);
  const [showFailedOnly, setShowFailedOnly] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BatchRowResult[] | null>(null);

  /* Abort any active worker cleanly if user switches views or unmounts mid-batch */
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const deferredRawText = useDeferredValue(rawText);
  const parsed = useMemo(() => parseBatchTable(deferredRawText, hasHeader), [deferredRawText, hasHeader]);
  const colOptions = useMemo(
    () => parsed.headers.map((h, i) => ({ value: String(i), label: `${i + 1} · ${h}` })),
    [parsed.headers],
  );
  const optionalColOptions = useMemo(
    () => [{ value: "none", label: "None" }, ...colOptions],
    [colOptions],
  );

  const clampedCol = (idx: number) => Math.min(Math.max(0, idx), Math.max(0, parsed.headers.length - 1));
  const parseOptCol = (v: string): number | null => {
    if (v === "none") return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n < parsed.headers.length ? n : null;
  };

  const applyAutoMapping = (headers: string[], nextMode: "raw" | "gs1") => {
    if (headers.length === 0) return;
    const detected = autoDetectBatchMapping(headers, nextMode);
    setPayloadCol(detected.payloadCol);
    setFilenameCol(detected.filenameCol !== null ? String(detected.filenameCol) : "none");
    setCaptionCol(detected.captionCol !== null ? String(detected.captionCol) : "none");
    if (nextMode === "gs1") {
      setGs1GtinCol(detected.gs1GtinCol);
      setGs1CpvCol(detected.gs1CpvCol !== null ? String(detected.gs1CpvCol) : "none");
      setGs1LotCol(detected.gs1LotCol !== null ? String(detected.gs1LotCol) : "none");
      setGs1SerialCol(detected.gs1SerialCol !== null ? String(detected.gs1SerialCol) : "none");
      setGs1ExpiryCol(detected.gs1ExpiryCol !== null ? String(detected.gs1ExpiryCol) : "none");
    }
  };

  const gs1DomainError = mode === "gs1" ? validateGs1Domain(gs1Domain) : null;
  const gs1DomainSuggestion = mode === "gs1" && gs1DomainError ? suggestCleanGs1Domain(gs1Domain) : null;

  const mapping: BatchMapping = useMemo(
    () => ({
      mode,
      payloadCol: Math.min(Math.max(0, payloadCol), Math.max(0, parsed.headers.length - 1)),
      filenameCol: parseOptCol(filenameCol),
      captionCol: parseOptCol(captionCol),
      gs1Domain,
      gs1GtinCol: Math.min(Math.max(0, gs1GtinCol), Math.max(0, parsed.headers.length - 1)),
      gs1CpvCol: parseOptCol(gs1CpvCol),
      gs1LotCol: parseOptCol(gs1LotCol),
      gs1SerialCol: parseOptCol(gs1SerialCol),
      gs1ExpiryCol: parseOptCol(gs1ExpiryCol),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      mode,
      payloadCol,
      filenameCol,
      captionCol,
      gs1Domain,
      gs1GtinCol,
      gs1CpvCol,
      gs1LotCol,
      gs1SerialCol,
      gs1ExpiryCol,
      parsed.headers.length,
    ],
  );

  const samplePreview = useMemo(
    () => resolveBatchSampleRow(parsed.rows, mapping, sampleRowIndex),
    [parsed.rows, mapping, sampleRowIndex],
  );

  useEffect(() => {
    if (!onPreviewChange || deferredRawText !== rawText) return;
    if (
      lastEmittedPreviewRef.current &&
      isSameBatchPreview(lastEmittedPreviewRef.current, samplePreview)
    ) {
      return;
    }
    lastEmittedPreviewRef.current = samplePreview;
    onPreviewChange(samplePreview);
  }, [onPreviewChange, samplePreview, deferredRawText, rawText]);

  const loadDemo = (kind: "raw" | "gs1") => {
    setHasHeader(true);
    setResults(null);
    setShowFailedOnly(false);
    onSampleRowIndexChange?.(0);
    if (kind === "gs1") {
      setMode("gs1");
      setRawText(DEMO_GS1_CSV);
      setGs1GtinCol(0);
      setGs1CpvCol("1");
      setGs1LotCol("2");
      setGs1SerialCol("3");
      setGs1ExpiryCol("4");
      setFilenameCol("3");
      setCaptionCol("5");
    } else {
      setMode("raw");
      setRawText(DEMO_CSV);
      setPayloadCol(1);
      setFilenameCol("0");
      setCaptionCol("2");
    }
    if (setStyle && style.frameStyle === "none") {
      const prevFrame = style.frameStyle;
      setStyle((s) => ({ ...s, frameStyle: "bottom" }));
      toast("success", "Loaded 3-row demo CSV & turned on Bottom frame for captions", {
        label: "Undo frame",
        onClick: () => setStyle((s) => ({ ...s, frameStyle: prevFrame })),
      });
    } else {
      toast("success", "Loaded 3-row demo CSV");
    }
  };

  const downloadSampleCsv = () => {
    const sample = mode === "gs1" ? DEMO_GS1_CSV : DEMO_CSV;
    downloadBlob(
      new Blob([sample], { type: "text/csv;charset=utf-8" }),
      mode === "gs1" ? "stitchcode-gs1-sample.csv" : "stitchcode-batch-sample.csv",
    );
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("error", "CSV file too large — keep it under 5 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? "");
      setRawText(content);
      setResults(null);
      setShowFailedOnly(false);
      onSampleRowIndexChange?.(0);
      const nextParsed = parseBatchTable(content, hasHeader);
      if (hasHeader && nextParsed.headers.length > 0) {
        applyAutoMapping(nextParsed.headers, mode);
      }
      toast("success", `Loaded ${file.name} (${nextParsed.rows.length} rows)`);
    };
    reader.onerror = () => toast("error", "Couldn't read that CSV file");
    reader.readAsText(file);
  };

  const runBatch = async () => {
    const currentParsed =
      deferredRawText === rawText ? parsed : parseBatchTable(rawText, hasHeader);
    const currentRows = currentParsed.rows;
    if (currentRows.length === 0 || gs1DomainError) return;
    const currentColCount = currentParsed.headers.length;
    const clampToCurrent = (idx: number) =>
      Math.min(Math.max(0, idx), Math.max(0, currentColCount - 1));
    const parseOptToCurrent = (v: string): number | null => {
      if (v === "none") return null;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 && n < currentColCount ? n : null;
    };
    const currentMapping: BatchMapping =
      deferredRawText === rawText
        ? mapping
        : {
            mode,
            payloadCol: clampToCurrent(payloadCol),
            filenameCol: parseOptToCurrent(filenameCol),
            captionCol: parseOptToCurrent(captionCol),
            gs1Domain,
            gs1GtinCol: clampToCurrent(gs1GtinCol),
            gs1CpvCol: parseOptToCurrent(gs1CpvCol),
            gs1LotCol: parseOptToCurrent(gs1LotCol),
            gs1SerialCol: parseOptToCurrent(gs1SerialCol),
            gs1ExpiryCol: parseOptToCurrent(gs1ExpiryCol),
          };
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setResults(null);
    setShowFailedOnly(false);
    setProgress({ done: 0, total: currentRows.length });

    try {
      const { zip, results: rowResults } = await generateBatchZip(currentRows, currentMapping, style, {
        format,
        verifyDecode: verifyDecode && currentRows.length <= 50,
        signal: ac.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setResults(rowResults);
      const okCount = rowResults.filter((r) => r.status === "ok").length;
      if (!ac.signal.aborted && okCount > 0) {
        const day = new Date().toISOString().slice(0, 10);
        downloadBlob(new Blob([zip], { type: "application/zip" }), `stitchcode-batch-${day}.zip`);
        toast("success", `ZIP ready — ${okCount} QR code${okCount === 1 ? "" : "s"} + manifest.csv`);
      } else if (ac.signal.aborted) {
        toast("info", "Batch cancelled");
      } else {
        toast("error", "No valid rows could be generated — check errors below");
      }
    } catch {
      toast("error", "Batch export failed — try again");
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const exportFailedRowsCsv = () => {
    if (!results) return;
    const failed = results.filter((r) => r.status !== "ok" || r.decoded === "fail");
    if (failed.length === 0) return;
    const lines = [
      "row,filename,payload,error",
      ...failed.map((r) =>
        [
          String(r.index),
          csvCell(r.filename),
          csvCell(r.payload),
          csvCell(r.error ?? "scan verification failed"),
        ].join(","),
      ),
    ];
    downloadBlob(
      new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }),
      "stitchcode-failed-rows.csv",
    );
  };

  const okTotal = results ? results.filter((r) => r.status === "ok").length : 0;
  const decodeFailTotal = results
    ? results.filter((r) => r.status === "ok" && r.decoded === "fail").length
    : 0;
  const decodeErrTotal = results
    ? results.filter((r) => r.status === "ok" && r.decoded === "error").length
    : 0;
  const errorTotal = results
    ? results.filter((r) => r.status !== "ok" || r.decoded === "fail").length
    : 0;
  const visibleResults = results
    ? showFailedOnly
      ? results.filter((r) => r.status !== "ok" || r.decoded === "fail")
      : results
    : null;

  const isPrintVector = format === "pdf" || format === "eps";
  const safePdfWidthMm = clampPrintWidthMm(style.pdfWidthMm);
  const progressPct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <IndustrialCard id="batch" stripe="var(--t-accent2)">
      <div className="p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-[17px] font-black tracking-tight text-ink">
              01 · Batch CSV → ZIP
            </h2>
            <p className="mt-0.5 text-[11.5px] font-semibold text-ink-muted">
              Generates up to {BATCH_MAX_ROWS} QR codes offline using your current style, logo, and frame settings.
            </p>
          </div>
          <Tele tone="ok" className="shrink-0 whitespace-nowrap">
            <Archive size={11} aria-hidden="true" /> 100% local ZIP
          </Tele>
        </div>

        {/* quick actions */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Pill variant="dark" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => fileRef.current?.click()}>
            <Upload size={12} aria-hidden="true" /> Upload CSV / TSV
          </Pill>
          <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => loadDemo("raw")}>
            <Sparkles size={12} aria-hidden="true" /> Load 3-row demo
          </Pill>
          <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => loadDemo("gs1")}>
            <FileSpreadsheet size={12} aria-hidden="true" /> GS1 hangtag demo
          </Pill>
          <button
            type="button"
            onClick={downloadSampleCsv}
            className="ml-auto inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-full px-2 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-dim hover:text-ink"
          >
            <Download size={11} aria-hidden="true" /> Sample CSV
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain"
            aria-label="Upload CSV or TSV spreadsheet"
            className="hidden"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-[12px] transition-shadow ${dragging ? "ring-2 ring-accent2" : ""}`}
        >
          <textarea
            value={rawText}
            onChange={(e) => {
              const next = e.target.value;
              const wasEmpty = !rawText.trim();
              setRawText(next);
              setResults(null);
              if (wasEmpty && next.includes("\n") && hasHeader) {
                const nextParsed = parseBatchTable(next, true);
                if (nextParsed.headers.length > 0) applyAutoMapping(nextParsed.headers, mode);
              }
            }}
            rows={5}
            aria-label="CSV or TSV batch input"
            placeholder={"Drop a .csv / .tsv file here or paste rows:\nsku,url,caption\nSKU-001,https://example.com/001,SCAN ME"}
            className="w-full rounded-[12px] border-[1.5px] border-ink bg-surface px-3.5 py-2.5 font-mono text-[12px] font-medium text-ink placeholder:text-ink-muted shadow-brutal-sm focus:shadow-brutal"
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-bold text-ink-dim">
          <label className="flex min-h-[28px] cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={hasHeader}
              onChange={(e) => setHasHeader(e.target.checked)}
              className="h-5 w-5 accent-accent"
            />
            First row is column headers
          </label>
          {parsed.rows.length > 0 && (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ok">
              ✓ {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} ready (
              {parsed.delimiter === "\t" ? "TSV" : parsed.delimiter === ";" ? "CSV ;" : "CSV"})
            </span>
          )}
        </div>
        {parsed.truncated && (
          <p className="mt-2 flex items-center gap-1.5 rounded-[10px] border-[1.5px] border-warn/40 bg-warn/10 px-3 py-1.5 text-[11px] font-bold text-warn">
            <TriangleAlert size={13} className="shrink-0" aria-hidden="true" />
            Input has {parsed.totalRowCount} data rows — capped at {BATCH_MAX_ROWS} rows per ZIP (split your CSV to export the rest).
          </p>
        )}

        {/* Interactive parsed preview table — mouse & keyboard accessible */}
        {parsed.rows.length > 0 && (
          <div className="mt-3 overflow-hidden rounded-[10px] border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-line bg-surface2/55 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
              <span>Preview rows (click or press Enter to proof in Card 03)</span>
              <span>
                Showing {Math.min(5, parsed.rows.length)} of {parsed.rows.length}
                {parsed.headers.length > 5 ? ` · +${parsed.headers.length - 5} more cols` : ""}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-mono text-[11.5px]">
                <thead>
                  <tr className="border-b border-line-soft bg-surface2/30 text-[11px] uppercase text-ink-muted">
                    <th className="px-2.5 py-1.5">#</th>
                    {parsed.headers.slice(0, 5).map((h, i) => (
                      <th key={i} className="max-w-[140px] truncate px-2.5 py-1.5">
                        {h}
                      </th>
                    ))}
                    {parsed.headers.length > 5 && (
                      <th className="whitespace-nowrap px-2.5 py-1.5 text-accent2">
                        +{parsed.headers.length - 5} more
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {parsed.rows.slice(0, 5).map((r, rIdx) => {
                    const selected = rIdx === sampleRowIndex;
                    return (
                      <tr
                        key={rIdx}
                        tabIndex={0}
                        aria-selected={selected}
                        onClick={() => onSampleRowIndexChange?.(rIdx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onSampleRowIndexChange?.(rIdx);
                          }
                        }}
                        className={`cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent2 ${
                          selected
                            ? "bg-accent/15 font-bold text-ink"
                            : "text-ink-dim hover:bg-surface2/60"
                        }`}
                      >
                        <td className="px-2.5 py-2 text-ink-muted">
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSampleRowIndexChange?.(rIdx);
                            }}
                            aria-label={`Proof row ${rIdx + 1} in Card 03`}
                            className="cursor-pointer font-mono font-bold text-inherit"
                          >
                            {rIdx + 1}
                          </button>
                        </td>
                        {r.slice(0, 5).map((cell, cIdx) => (
                          <td key={cIdx} className="max-w-[140px] truncate px-2.5 py-2">
                            {cell || "—"}
                          </td>
                        ))}
                        {parsed.headers.length > 5 && (
                          <td className="max-w-[120px] truncate px-2.5 py-2 text-ink-muted">
                            {r[5] || "—"}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {parsed.headers.length > 0 && (
          <div className="mt-4 space-y-4 rounded-[12px] border-[1.5px] border-line bg-surface2/50 p-4">
            <div className="space-y-3">
              <div>
                <span id={payloadModeId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                  Payload mode
                </span>
                <Seg<"raw" | "gs1">
                  aria-labelledby={payloadModeId}
                  value={mode}
                  onChange={(nextMode) => {
                    setMode(nextMode);
                    if (hasHeader && parsed.headers.length > 0) {
                      applyAutoMapping(parsed.headers, nextMode);
                    }
                  }}
                  options={[
                    { value: "raw", label: "Raw URL / text" },
                    { value: "gs1", label: "GS1 Digital Link" },
                  ]}
                />
              </div>
              <div>
                <span id={exportFormatId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                  Export format
                </span>
                <Seg<BatchFormat>
                  aria-labelledby={exportFormatId}
                  value={format}
                  onChange={setFormat}
                  options={[
                    { value: "svg", label: "SVG" },
                    { value: "png", label: "PNG" },
                    { value: "pdf", label: "PDF" },
                    { value: "eps", label: "EPS" },
                    { value: "svg+png", label: "SVG+PNG" },
                  ]}
                />
              </div>
            </div>

            {/* Inline PDF / EPS print controls inside BatchPanel (fixes P0 hidden sizing bug!) */}
            {isPrintVector && setStyle && (
              <div className="rounded-[10px] border border-line bg-surface px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-muted">
                    {format.toUpperCase()} Trim
                  </span>
                  {[25, 35, 50, 75, 100].map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      aria-pressed={safePdfWidthMm === mm}
                      onClick={() => setStyle((s) => ({ ...s, pdfWidthMm: mm }))}
                      className={`min-h-[26px] cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                        safePdfWidthMm === mm
                          ? "border-ink bg-active-bg text-active-ink"
                          : "border-line bg-surface text-ink-muted hover:border-ink hover:text-ink"
                      }`}
                    >
                      {mm}mm
                    </button>
                  ))}
                  <ClampedNumberInput
                    value={safePdfWidthMm}
                    min={MIN_PRINT_WIDTH_MM}
                    max={MAX_PRINT_WIDTH_MM}
                    onCommit={(pdfWidthMm) => setStyle((s) => ({ ...s, pdfWidthMm }))}
                    unit="mm"
                    ariaLabel="Batch print width in millimeters"
                    size="sm"
                    className="ml-auto"
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4">
                  <label className="flex min-h-[26px] cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink-dim">
                    <input
                      type="checkbox"
                      checked={style.pdfCropMarks}
                      onChange={(e) => setStyle((s) => ({ ...s, pdfCropMarks: e.target.checked }))}
                      className="h-4 w-4 accent-accent"
                    />
                    Crop marks + 3mm bleed
                  </label>
                  <label className="flex min-h-[26px] cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink-dim">
                    <input
                      type="checkbox"
                      checked={style.pdfColorSpace === "cmyk"}
                      onChange={(e) =>
                        setStyle((s) => ({
                          ...s,
                          pdfColorSpace: e.target.checked ? "cmyk" : "rgb",
                        }))
                      }
                      className="h-4 w-4 accent-accent"
                    />
                    K-Only CMYK
                  </label>
                </div>
              </div>
            )}

            {mode === "raw" ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField
                  label="Payload column"
                  value={String(clampedCol(payloadCol))}
                  onChange={(v) => setPayloadCol(Number(v))}
                  options={colOptions}
                />
                <SelectField
                  label="Filename column"
                  value={filenameCol}
                  onChange={setFilenameCol}
                  options={optionalColOptions}
                />
                <SelectField
                  label="Caption override"
                  value={captionCol}
                  onChange={setCaptionCol}
                  options={optionalColOptions}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <TextInput
                  label="Brand website domain"
                  required
                  value={gs1Domain}
                  onChange={setGs1Domain}
                  error={gs1DomainError ?? undefined}
                  errorAction={
                    gs1DomainSuggestion
                      ? {
                          label: `Use ${gs1DomainSuggestion}`,
                          onClick: () => setGs1Domain(gs1DomainSuggestion),
                        }
                      : undefined
                  }
                  placeholder="id.example.com"
                />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <SelectField
                    label="Product barcode (GTIN)"
                    value={String(clampedCol(gs1GtinCol))}
                    onChange={(v) => setGs1GtinCol(Number(v))}
                    options={colOptions}
                  />
                  <SelectField
                    label="Product variant"
                    value={gs1CpvCol}
                    onChange={setGs1CpvCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Batch or lot"
                    value={gs1LotCol}
                    onChange={setGs1LotCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Serial number"
                    value={gs1SerialCol}
                    onChange={setGs1SerialCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Expiry date"
                    value={gs1ExpiryCol}
                    onChange={setGs1ExpiryCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Filename"
                    value={filenameCol}
                    onChange={setFilenameCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Caption override"
                    value={captionCol}
                    onChange={setCaptionCol}
                    options={optionalColOptions}
                  />
                </div>
              </div>
            )}

            {captionCol !== "none" && style.frameStyle === "none" && (
              <div
                role="note"
                data-testid="batch-caption-frame-notice"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-warn/50 bg-warn/10 px-3 py-2 text-[12px] font-bold text-ink"
              >
                <span>
                  Frame is currently Off — your mapped captions won&apos;t appear on the QR codes or ZIP files until you turn a frame on.
                </span>
                {setStyle && (
                  <button
                    type="button"
                    onClick={() => {
                      setStyle((s) => ({ ...s, frameStyle: "bottom" }));
                      toast("success", "Turned on Bottom frame so batch captions print cleanly");
                    }}
                    className="inline-flex min-h-[40px] cursor-pointer items-center rounded-full border-[1.5px] border-ink bg-active-bg px-3 py-1 text-[11.5px] font-extrabold text-active-ink lg:min-h-[30px]"
                  >
                    Turn on Bottom frame
                  </button>
                )}
              </div>
            )}

            {running && (
              <div aria-live="polite" className="space-y-1">
                <div className="flex justify-between font-mono text-[10.5px] font-bold text-ink-dim">
                  <span>Generating {format.toUpperCase()} archive…</span>
                  <span>{progress.done} / {progress.total} ({progressPct}%)</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-ink bg-surface">
                  <div
                    className="h-full bg-accent transition-[width] duration-150"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex min-h-[28px] cursor-pointer items-center gap-2 text-[11.5px] font-bold text-ink-dim">
                <input
                  type="checkbox"
                  checked={verifyDecode && parsed.rows.length <= 50}
                  disabled={parsed.rows.length > 50}
                  onChange={(e) => setVerifyDecode(e.target.checked)}
                  className="h-5 w-5 accent-accent"
                />
                Decode-verify every code {parsed.rows.length > 50 ? "(auto-off above 50 rows)" : "(≤ 50 rows)"}
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {running && (
                  <Pill
                    variant="ghost"
                    className="px-3.5! py-2! text-[11px]!"
                    onClick={() => abortRef.current?.abort()}
                  >
                    <CircleX size={13} aria-hidden="true" /> Cancel
                  </Pill>
                )}
                <Pill onClick={runBatch} disabled={running || parsed.rows.length === 0 || Boolean(gs1DomainError)}>
                  <Archive size={14} aria-hidden="true" />{" "}
                  {running
                    ? `Building ${progress.done} / ${progress.total}…`
                    : "Build & download ZIP"}
                </Pill>
              </div>
            </div>
          </div>
        )}

        {results && visibleResults && (
          <div className="mt-4 overflow-hidden rounded-[12px] border-[1.5px] border-line">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-dim">
              <span>Batch report</span>
              <div className="flex flex-wrap items-center gap-2 font-mono">
                <span className="text-ok">
                  {okTotal} of {results.length} generated
                </span>
                {decodeFailTotal > 0 && (
                  <span className="text-danger">· {decodeFailTotal} scan failed</span>
                )}
                {decodeErrTotal > 0 && (
                  <span className="text-warn">· {decodeErrTotal} scan n/a</span>
                )}
                {errorTotal > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowFailedOnly((f) => !f)}
                      className="min-h-[24px] cursor-pointer rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-bold text-ink hover:border-ink"
                    >
                      {showFailedOnly ? "Show all" : `Failed only (${errorTotal})`}
                    </button>
                    <button
                      type="button"
                      onClick={exportFailedRowsCsv}
                      className="min-h-[24px] cursor-pointer rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 text-[10px] font-bold text-danger hover:border-danger"
                    >
                      Export failed CSV
                    </button>
                  </>
                )}
              </div>
            </div>
            <ul className="max-h-56 divide-y divide-line-soft overflow-y-auto bg-surface text-[11.5px]">
              {visibleResults.map((r) => {
                const scanFail = r.status === "ok" && r.decoded === "fail";
                const scanErr = r.status === "ok" && r.decoded === "error";
                return (
                  <li key={r.index} className="flex items-center gap-2.5 px-4 py-1.5">
                    {r.status !== "ok" || scanFail ? (
                      <TriangleAlert size={13} className="shrink-0 text-danger" aria-hidden="true" />
                    ) : scanErr ? (
                      <TriangleAlert size={13} className="shrink-0 text-warn" aria-hidden="true" />
                    ) : (
                      <CircleCheck size={13} className="shrink-0 text-ok" aria-hidden="true" />
                    )}
                    <span className="font-mono font-bold text-ink">{r.filename}</span>
                    {scanFail && (
                      <span className="shrink-0 rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 font-mono text-micro font-bold uppercase text-danger">
                        scan failed
                      </span>
                    )}
                    {scanErr && (
                      <span className="shrink-0 rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 font-mono text-micro font-bold uppercase text-warn">
                        scan n/a
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-ink-muted">
                      {r.status === "ok" ? r.payload : r.error}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </IndustrialCard>
  );
}
