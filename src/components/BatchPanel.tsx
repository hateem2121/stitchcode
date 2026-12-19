import { useEffect, useId, useMemo, useRef, useState } from "react";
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
import {
  BATCH_MAX_ROWS,
  generateBatchZip,
  parseBatchTable,
  resolveBatchSample,
  type BatchFormat,
  type BatchMapping,
  type BatchRowResult,
  type BatchSample,
} from "../lib/batch";
import { downloadBlob } from "../lib/qr";
import type { StyleState } from "../lib/style";
import { IndustrialCard, Pill, Seg, SelectField, Tele, useToast } from "./ui";

const DEMO_CSV = [
  "sku,url,caption",
  "TEE-BLK-S,https://example.com/tag/TEE-BLK-S,SCAN FOR CARE",
  "TEE-BLK-M,https://example.com/tag/TEE-BLK-M,SCAN FOR CARE",
  "HOODIE-OLV-L,https://example.com/tag/HOODIE-OLV-L,AUTHENTICITY",
].join("\n");

const DEMO_GS1_CSV = [
  "gtin,lot,serial,caption",
  "9506000134352,AW26-01,SN0001,SCAN HANGTAG",
  "9506000134352,AW26-01,SN0002,SCAN HANGTAG",
  "9506000134352,AW26-01,SN0003,SCAN HANGTAG",
].join("\n");

export function BatchPanel({
  style,
  setStyle,
  onSampleChange,
}: {
  style: StyleState;
  setStyle?: (fn: (s: StyleState) => StyleState) => void;
  onSampleChange?: (sample: BatchSample | null) => void;
}) {
  const toast = useToast();
  const payloadModeId = useId();
  const exportFormatId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [rawText, setRawText] = useState("");
  const [hasHeader, setHasHeader] = useState(true);
  const [mode, setMode] = useState<"raw" | "gs1">("raw");
  const [payloadCol, setPayloadCol] = useState(1);
  const [filenameCol, setFilenameCol] = useState<string>("0");
  const [captionCol, setCaptionCol] = useState<string>("none");
  const [gs1Domain, setGs1Domain] = useState("id.example.com");
  const [gs1GtinCol, setGs1GtinCol] = useState(0);
  const [gs1LotCol, setGs1LotCol] = useState<string>("1");
  const [gs1SerialCol, setGs1SerialCol] = useState<string>("2");
  const [format, setFormat] = useState<BatchFormat>("svg");
  const [verifyDecode, setVerifyDecode] = useState(true);
  const [dragging, setDragging] = useState(false);

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<BatchRowResult[] | null>(null);

  const parsed = useMemo(() => parseBatchTable(rawText, hasHeader), [rawText, hasHeader]);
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

  const resolvedCaptionCol = parseOptCol(captionCol);
  const currentMapping: BatchMapping = useMemo(
    () => ({
      mode,
      payloadCol: Math.min(Math.max(0, payloadCol), Math.max(0, parsed.headers.length - 1)),
      filenameCol: parseOptCol(filenameCol),
      captionCol: resolvedCaptionCol,
      gs1Domain,
      gs1GtinCol: Math.min(Math.max(0, gs1GtinCol), Math.max(0, parsed.headers.length - 1)),
      gs1LotCol: parseOptCol(gs1LotCol),
      gs1SerialCol: parseOptCol(gs1SerialCol),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, payloadCol, filenameCol, resolvedCaptionCol, gs1Domain, gs1GtinCol, gs1LotCol, gs1SerialCol, parsed.headers.length],
  );

  const sampleRow = useMemo(
    () => resolveBatchSample(parsed.rows, currentMapping),
    [parsed.rows, currentMapping],
  );

  useEffect(() => {
    onSampleChange?.(sampleRow);
  }, [onSampleChange, sampleRow]);

  useEffect(() => {
    return () => {
      onSampleChange?.(null);
    };
  }, [onSampleChange]);

  const loadDemo = (kind: "raw" | "gs1") => {
    setHasHeader(true);
    setResults(null);
    if (kind === "gs1") {
      setMode("gs1");
      setRawText(DEMO_GS1_CSV);
      setGs1GtinCol(0);
      setGs1LotCol("1");
      setGs1SerialCol("2");
      setFilenameCol("2");
      setCaptionCol("3");
    } else {
      setMode("raw");
      setRawText(DEMO_CSV);
      setPayloadCol(1);
      setFilenameCol("0");
      setCaptionCol("2");
    }
    toast("success", "Loaded 3-row demo CSV");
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
      setRawText(String(reader.result ?? ""));
      setResults(null);
      toast("success", `Loaded ${file.name}`);
    };
    reader.onerror = () => toast("error", "Couldn't read that CSV file");
    reader.readAsText(file);
  };

  const runBatch = async () => {
    if (parsed.rows.length === 0) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setResults(null);
    setProgress({ done: 0, total: parsed.rows.length });

    try {
      const { zip, results: rowResults } = await generateBatchZip(parsed.rows, currentMapping, style, {
        format,
        verifyDecode: verifyDecode && parsed.rows.length <= 50,
        signal: ac.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setResults(rowResults);
      const okCount = rowResults.filter((r) => r.status === "ok").length;
      if (!ac.signal.aborted && okCount > 0) {
        const day = new Date().toISOString().slice(0, 10);
        const copy = new Uint8Array(zip.byteLength);
        copy.set(zip);
        downloadBlob(new Blob([copy], { type: "application/zip" }), `stitchcode-batch-${day}.zip`);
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

  const okTotal = results ? results.filter((r) => r.status === "ok").length : 0;
  const decodeFailTotal = results
    ? results.filter((r) => r.status === "ok" && r.decoded === "fail").length
    : 0;
  const decodeErrTotal = results
    ? results.filter((r) => r.status === "ok" && r.decoded === "error").length
    : 0;

  return (
    <IndustrialCard id="batch" stripe="var(--t-accent2)">
      <div className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-black tracking-tight text-ink">
              Batch CSV → ZIP
            </h2>
            <p className="mt-0.5 text-[11.5px] font-semibold text-ink-muted">
              Generates up to {BATCH_MAX_ROWS} QR codes offline using your current style, logo, and frame settings.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden font-mono text-[10.5px] font-semibold text-ink-muted sm:inline-block">
              Drop a CSV/TSV file here
            </span>
            <Tele tone="ok">
              <Archive size={11} /> 100% local ZIP
            </Tele>
          </div>
        </div>

        {/* quick actions */}
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Pill variant="dark" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => fileRef.current?.click()}>
            <Upload size={12} /> Upload CSV / TSV
          </Pill>
          <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => loadDemo("raw")}>
            <Sparkles size={12} /> Load 3-row demo
          </Pill>
          <Pill variant="ghost" className="px-3.5! py-1.5! text-[10.5px]!" onClick={() => loadDemo("gs1")}>
            <FileSpreadsheet size={12} /> GS1 hangtag demo
          </Pill>
          <button
            type="button"
            onClick={downloadSampleCsv}
            className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-ink-dim hover:text-ink"
          >
            <Download size={11} /> Sample CSV
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,text/csv,text/tab-separated-values,text/plain"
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
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDragging(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-[12px] transition-[transform,box-shadow] duration-200 ${
            dragging ? "scale-[1.005]" : ""
          }`}
        >
          <textarea
            value={rawText}
            onChange={(e) => {
              setRawText(e.target.value);
              setResults(null);
            }}
            rows={5}
            aria-label="CSV or TSV batch input"
            placeholder={"sku,url,caption\nSKU-001,https://example.com/001,SCAN ME"}
            className={`w-full rounded-[12px] border-[1.5px] px-3.5 py-2.5 font-mono text-[12px] font-medium text-ink placeholder:text-ink-muted/60 transition-[background-color,border-color,box-shadow] focus:shadow-brutal ${
              dragging
                ? "border-dashed border-accent2 bg-accent2/10 shadow-brutal"
                : "border-ink bg-surface shadow-brutal-sm"
            }`}
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] font-bold text-ink-dim">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={hasHeader}
              onChange={(e) => setHasHeader(e.target.checked)}
              className="h-4 w-4 accent-[var(--t-accent)]"
            />
            First row is column headers
          </label>
          {parsed.rows.length > 0 && (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ok">
              ✓ {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} ready (
              {parsed.delimiter === "\t" ? "TSV" : "CSV"})
            </span>
          )}
        </div>
        {parsed.truncated && (
          <p className="mt-2 flex items-center gap-1.5 rounded-[10px] border-[1.5px] border-warn/40 bg-warn/10 px-3 py-1.5 text-[11px] font-bold text-warn">
            <TriangleAlert size={13} className="shrink-0" />
            Input has {parsed.totalRowCount} data rows — capped at {BATCH_MAX_ROWS} rows per ZIP (split your CSV to export the rest).
          </p>
        )}

        {parsed.headers.length > 0 && (
          <div className="mt-5 space-y-4 rounded-[12px] border-[1.5px] border-line bg-surface2/50 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span id={payloadModeId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                  Payload mode
                </span>
                <Seg<"raw" | "gs1">
                  aria-labelledby={payloadModeId}
                  value={mode}
                  onChange={setMode}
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
                    { value: "svg+png", label: "SVG+PNG" },
                  ]}
                />
              </div>
            </div>

            {format === "pdf" && setStyle && (
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line/60 pb-3 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-ink-dim">
                    Vector PDF · exact mm
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[25, 35, 50, 75, 100].map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setStyle((s) => ({ ...s, pdfWidthMm: mm }))}
                        aria-pressed={style.pdfWidthMm === mm}
                        className={`min-h-[28px] rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-micro font-bold transition-colors ${
                          style.pdfWidthMm === mm
                            ? "border-ink bg-ink text-bg"
                            : "border-line bg-surface text-ink-muted hover:border-ink hover:text-ink"
                        }`}
                      >
                        {mm}mm
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-[11.5px] font-bold text-ink-dim">
                  <input
                    type="checkbox"
                    checked={style.pdfCropMarks}
                    onChange={(e) =>
                      setStyle((s) => ({ ...s, pdfCropMarks: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--t-accent)]"
                  />
                  Crop marks + 3mm bleed
                </label>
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
                <div>
                  <SelectField
                    label="Caption override"
                    value={captionCol}
                    onChange={setCaptionCol}
                    options={optionalColOptions}
                  />
                  {resolvedCaptionCol !== null && style.frameStyle === "none" && (
                    <p className="mt-1.5 pl-1 text-[11px] font-semibold text-ink-muted">
                      Mapped captions auto-enable the Bottom frame.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                    Resolver domain
                  </label>
                  <input
                    value={gs1Domain}
                    onChange={(e) => setGs1Domain(e.target.value)}
                    placeholder="id.example.com"
                    className="w-full rounded-full border-[1.5px] border-ink bg-surface px-4 py-1.5 text-[12.5px] font-semibold text-ink shadow-brutal-sm"
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <SelectField
                    label="GTIN column"
                    value={String(clampedCol(gs1GtinCol))}
                    onChange={(v) => setGs1GtinCol(Number(v))}
                    options={colOptions}
                  />
                  <SelectField
                    label="Lot (AI 10)"
                    value={gs1LotCol}
                    onChange={setGs1LotCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Serial (AI 21)"
                    value={gs1SerialCol}
                    onChange={setGs1SerialCol}
                    options={optionalColOptions}
                  />
                  <SelectField
                    label="Filename"
                    value={filenameCol}
                    onChange={setFilenameCol}
                    options={optionalColOptions}
                  />
                  <div>
                    <SelectField
                      label="Caption override"
                      value={captionCol}
                      onChange={setCaptionCol}
                      options={optionalColOptions}
                    />
                    {resolvedCaptionCol !== null && style.frameStyle === "none" && (
                      <p className="mt-1.5 pl-1 text-[11px] font-semibold text-ink-muted">
                        Mapped captions auto-enable the Bottom frame.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-bold text-ink-dim">
                <input
                  type="checkbox"
                  checked={verifyDecode && parsed.rows.length <= 50}
                  disabled={parsed.rows.length > 50}
                  onChange={(e) => setVerifyDecode(e.target.checked)}
                  className="h-4 w-4 accent-[var(--t-accent)]"
                />
                Decode-verify every code {parsed.rows.length > 50 ? "(auto-off above 50 rows)" : "(≤ 50 rows)"}
              </label>

              <div className="flex items-center gap-2">
                {running && (
                  <Pill
                    variant="ghost"
                    className="px-3.5! py-2! text-[11px]!"
                    onClick={() => abortRef.current?.abort()}
                  >
                    <CircleX size={13} /> Cancel
                  </Pill>
                )}
                <Pill onClick={runBatch} disabled={running || parsed.rows.length === 0}>
                  <Archive size={14} />{" "}
                  {running
                    ? `Building ${progress.done} / ${progress.total}…`
                    : "Build & download ZIP"}
                </Pill>
              </div>
            </div>
          </div>
        )}

        {results && (
          <div className="mt-4 overflow-hidden rounded-[12px] border-[1.5px] border-line">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-line bg-surface2/60 px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.1em] text-ink-dim">
              <span>Batch report</span>
              <span className="flex items-center gap-2 font-mono">
                <span className="text-ok">
                  {okTotal} of {results.length} generated
                </span>
                {decodeFailTotal > 0 && (
                  <span className="text-danger">· {decodeFailTotal} scan failed</span>
                )}
                {decodeErrTotal > 0 && (
                  <span className="text-warn">· {decodeErrTotal} scan n/a</span>
                )}
              </span>
            </div>
            <ul className="max-h-56 divide-y divide-line-soft overflow-y-auto bg-surface text-[11.5px]">
              {results.map((r) => {
                const scanFail = r.status === "ok" && r.decoded === "fail";
                const scanErr = r.status === "ok" && r.decoded === "error";
                return (
                  <li key={r.index} className="flex items-center gap-2.5 px-4 py-1.5">
                    {r.status !== "ok" || scanFail ? (
                      <TriangleAlert size={13} className="shrink-0 text-danger" />
                    ) : scanErr ? (
                      <TriangleAlert size={13} className="shrink-0 text-warn" />
                    ) : (
                      <CircleCheck size={13} className="shrink-0 text-ok" />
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
