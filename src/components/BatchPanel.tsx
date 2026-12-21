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
  resolveBatchSampleRow,
  type BatchFormat,
  type BatchMapping,
  type BatchPreviewSnapshot,
  type BatchRowResult,
} from "../lib/batch";
import { suggestCleanGs1Domain, validateGs1Domain } from "../lib/payloads";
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
  "gtin,variant,lot,serial,expiry,caption",
  "9506000134352,AW26,LOT42,SN0001,2027-12-31,SCAN HANGTAG",
  "9506000134352,AW26,LOT42,SN0002,2028-02-29,SCAN HANGTAG",
  "9506000134352,AW26,LOT42,SN0003,2028-06-30,SCAN HANGTAG",
].join("\n");

export function BatchPanel({
  style,
  sampleRowIndex = 0,
  onSampleRowIndexChange,
  onPreviewChange,
}: {
  style: StyleState;
  sampleRowIndex?: number;
  onSampleRowIndexChange?: (index: number) => void;
  onPreviewChange?: (preview: BatchPreviewSnapshot) => void;
}) {
  const toast = useToast();
  const payloadModeId = useId();
  const exportFormatId = useId();
  const gs1DomainId = useId();
  const gs1DomainErrorId = `${gs1DomainId}-error`;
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
  const [gs1CpvCol, setGs1CpvCol] = useState<string>("none");
  const [gs1LotCol, setGs1LotCol] = useState<string>("1");
  const [gs1SerialCol, setGs1SerialCol] = useState<string>("2");
  const [gs1ExpiryCol, setGs1ExpiryCol] = useState<string>("none");
  const [format, setFormat] = useState<BatchFormat>("svg");
  const [verifyDecode, setVerifyDecode] = useState(true);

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
    onPreviewChange?.(samplePreview);
  }, [onPreviewChange, samplePreview]);

  const loadDemo = (kind: "raw" | "gs1") => {
    setHasHeader(true);
    setResults(null);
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
      onSampleRowIndexChange?.(0);
      toast("success", `Loaded ${file.name}`);
    };
    reader.onerror = () => toast("error", "Couldn't read that CSV file");
    reader.readAsText(file);
  };

  const runBatch = async () => {
    if (parsed.rows.length === 0 || gs1DomainError) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true);
    setResults(null);
    setProgress({ done: 0, total: parsed.rows.length });

    try {
      const { zip, results: rowResults } = await generateBatchZip(parsed.rows, mapping, style, {
        format,
        verifyDecode: verifyDecode && parsed.rows.length <= 50,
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
          <Tele tone="ok">
            <Archive size={11} /> 100% local ZIP
          </Tele>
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

        <textarea
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            setResults(null);
          }}
          rows={5}
          aria-label="CSV or TSV batch input"
          placeholder={"sku,url,caption\nSKU-001,https://example.com/001,SCAN ME"}
          className="w-full rounded-[12px] border-[1.5px] border-ink bg-surface px-3.5 py-2.5 font-mono text-[12px] font-medium text-ink placeholder:text-ink-muted/60 shadow-brutal-sm focus:shadow-brutal"
        />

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
            <div className="space-y-3">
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
                    { value: "eps", label: "EPS" },
                    { value: "svg+png", label: "SVG+PNG" },
                  ]}
                />
              </div>
            </div>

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
                <div>
                  <label htmlFor={gs1DomainId} className="mb-1.5 block text-[12px] font-bold text-ink-dim">
                    Brand website domain
                    <span aria-hidden="true" className="text-danger">
                      {" "}
                      *
                    </span>
                  </label>
                  <input
                    id={gs1DomainId}
                    value={gs1Domain}
                    onChange={(e) => setGs1Domain(e.target.value)}
                    placeholder="id.example.com"
                    aria-required="true"
                    aria-invalid={gs1DomainError ? "true" : undefined}
                    aria-describedby={gs1DomainError ? gs1DomainErrorId : undefined}
                    className={`w-full rounded-full border-[1.5px] bg-surface px-4 py-1.5 text-[12.5px] font-semibold text-ink shadow-brutal-sm ${
                      gs1DomainError
                        ? "border-danger focus:ring-2 focus:ring-danger/25"
                        : "border-ink"
                    }`}
                  />
                  {gs1DomainError && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
                      <p id={gs1DomainErrorId} role="alert" className="text-[11.5px] font-bold leading-snug text-danger">
                        {gs1DomainError}
                      </p>
                      {gs1DomainSuggestion && (
                        <button
                          type="button"
                          onClick={() => setGs1Domain(gs1DomainSuggestion)}
                          className="inline-flex max-w-full cursor-pointer items-center rounded-full border-[1.5px] border-ink bg-ink px-2.5 py-1 text-left font-mono text-[10.5px] font-bold break-all text-bg shadow-brutal-sm transition-colors hover:bg-ink/90 active:scale-95"
                        >
                          Use {gs1DomainSuggestion}
                        </button>
                      )}
                    </div>
                  )}
                </div>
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
                <Pill onClick={runBatch} disabled={running || parsed.rows.length === 0 || Boolean(gs1DomainError)}>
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
