import { useId, useMemo, useRef, useState } from "react";
import {
  FileSpreadsheet,
  Upload,
  Sparkles,
  Download,
  CircleX,
  CircleCheck,
  TriangleAlert,
  Archive,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  BATCH_MAX_ROWS,
  generateBatchZip,
  parseBatchTable,
  resolveBatchFilenames,
  resolveBatchRowStyle,
  resolveRowPayload,
  type BatchFormat,
  type BatchMapping,
  type BatchRowResult,
} from "../lib/batch";
import { createMatrix, downloadBlob, renderSVG, type FrameStyle, type QRMatrix } from "../lib/qr";
import { sanitizeSvg } from "../lib/sanitizeSvg";
import { toRenderOptions, type StyleState } from "../lib/style";
import { useLogoGrid } from "../lib/useLogoGrid";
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

const FRAME_LABELS: Record<Exclude<FrameStyle, "none">, string> = {
  bottom: "Bottom",
  top: "Top",
  box: "Box",
};

const PDF_WIDTH_PRESETS = [25, 35, 50, 75, 100] as const;

export function BatchPanel({
  style,
  setStyle,
  format: controlledFormat,
  onFormatChange,
}: {
  style: StyleState;
  setStyle?: (fn: (s: StyleState) => StyleState) => void;
  format?: BatchFormat;
  onFormatChange?: (format: BatchFormat) => void;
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
  const [uncontrolledFormat, setUncontrolledFormat] = useState<BatchFormat>("svg");
  const [verifyDecode, setVerifyDecode] = useState(true);
  const [sampleIndex, setSampleIndex] = useState(0);

  const format = controlledFormat ?? uncontrolledFormat;
  const setFormat = (next: BatchFormat) => {
    if (onFormatChange) onFormatChange(next);
    else setUncontrolledFormat(next);
  };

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
  const effectiveCaptionFrame: Exclude<FrameStyle, "none"> =
    style.frameStyle === "none" ? "bottom" : style.frameStyle;

  const mapping: BatchMapping = useMemo(
    () => ({
      mode,
      payloadCol: Math.min(Math.max(0, payloadCol), Math.max(0, parsed.headers.length - 1)),
      filenameCol:
        filenameCol === "none"
          ? null
          : Number.isInteger(Number(filenameCol)) &&
              Number(filenameCol) >= 0 &&
              Number(filenameCol) < parsed.headers.length
            ? Number(filenameCol)
            : null,
      captionCol: resolvedCaptionCol,
      gs1Domain,
      gs1GtinCol: Math.min(Math.max(0, gs1GtinCol), Math.max(0, parsed.headers.length - 1)),
      gs1LotCol:
        gs1LotCol === "none"
          ? null
          : Number.isInteger(Number(gs1LotCol)) &&
              Number(gs1LotCol) >= 0 &&
              Number(gs1LotCol) < parsed.headers.length
            ? Number(gs1LotCol)
            : null,
      gs1SerialCol:
        gs1SerialCol === "none"
          ? null
          : Number.isInteger(Number(gs1SerialCol)) &&
              Number(gs1SerialCol) >= 0 &&
              Number(gs1SerialCol) < parsed.headers.length
            ? Number(gs1SerialCol)
            : null,
    }),
    [
      mode,
      payloadCol,
      filenameCol,
      resolvedCaptionCol,
      gs1Domain,
      gs1GtinCol,
      gs1LotCol,
      gs1SerialCol,
      parsed.headers.length,
    ],
  );

  const filenames = useMemo(
    () => resolveBatchFilenames(parsed.rows, mapping.filenameCol),
    [parsed.rows, mapping.filenameCol],
  );

  const activeSampleIndex =
    parsed.rows.length > 0 ? Math.min(Math.max(0, sampleIndex), parsed.rows.length - 1) : 0;
  const sampleRow = parsed.rows[activeSampleIndex] ?? null;
  const sampleFilename = filenames[activeSampleIndex] ?? "";
  const sampleExtension = format === "svg+png" ? ".svg + .png" : `.${format}`;

  const samplePayloadResult = useMemo(
    () => (sampleRow ? resolveRowPayload(sampleRow, mapping) : null),
    [sampleRow, mapping],
  );

  const sampleCaption =
    sampleRow && mapping.captionCol !== null ? (sampleRow[mapping.captionCol] ?? "") : "";
  const sampleRowStyle = useMemo(
    () => resolveBatchRowStyle(style, sampleCaption),
    [style, sampleCaption],
  );

  const sampleMatrixResult = useMemo<{ matrix: QRMatrix | null; error: string | null }>(() => {
    if (!samplePayloadResult) return { matrix: null, error: null };
    if (!samplePayloadResult.ok) return { matrix: null, error: samplePayloadResult.error };
    try {
      return { matrix: createMatrix(samplePayloadResult.payload, style.ec), error: null };
    } catch {
      return { matrix: null, error: `Payload exceeds level ${style.ec} QR capacity` };
    }
  }, [samplePayloadResult, style.ec]);

  const sampleLogo = useLogoGrid(style.logo, sampleMatrixResult.matrix, {
    scale: style.logoScale,
    threshold: style.logoThreshold,
    edge: style.logoEdge,
    bg: style.transparentBg ? "transparent" : style.bg,
    mode: style.logoMode,
    ec: style.ec,
    brightness: style.logoBrightness,
    contrast: style.logoContrast,
    fade: style.logoFade,
  });

  const sampleSvg = useMemo(() => {
    if (!sampleMatrixResult.matrix) return "";
    return sanitizeSvg(
      renderSVG(
        sampleMatrixResult.matrix,
        toRenderOptions(sampleRowStyle, sampleLogo.grid, sampleLogo.n),
        180,
      ),
    );
  }, [sampleMatrixResult.matrix, sampleRowStyle, sampleLogo.grid, sampleLogo.n]);

  const sampleFormatSummary =
    format === "pdf"
      ? `${style.pdfWidthMm}mm PDF${style.pdfCropMarks ? " · crop marks" : ""}`
      : format === "svg"
        ? "SVG"
        : format === "png"
          ? `${style.exportPx}px PNG`
          : `SVG + ${style.exportPx}px PNG`;

  const sampleFrameSummary =
    sampleRowStyle.frameStyle === "none"
      ? "No frame"
      : `${FRAME_LABELS[sampleRowStyle.frameStyle]} frame active`;

  const loadDemo = (kind: "raw" | "gs1") => {
    setHasHeader(true);
    setResults(null);
    setSampleIndex(0);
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
      setSampleIndex(0);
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
            setSampleIndex(0);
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
          {parsed.rows.length > 0 ? (
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ok">
              ✓ {parsed.rows.length} row{parsed.rows.length === 1 ? "" : "s"} ready (
              {parsed.delimiter === "\t" ? "TSV" : "CSV"})
            </span>
          ) : parsed.headers.length > 0 ? (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-bold text-warn"
            >
              <TriangleAlert size={12} className="shrink-0" aria-hidden="true" />
              0 data rows — add rows below or uncheck "First row is column headers"
            </span>
          ) : null}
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
                  <SelectField
                    label="Caption override"
                    value={captionCol}
                    onChange={setCaptionCol}
                    options={optionalColOptions}
                  />
                </div>
              </div>
            )}

            {resolvedCaptionCol !== null && (
              <div
                data-testid="batch-caption-frame-bar"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface/80 px-3 py-2"
              >
                <div className="text-[11.5px] font-semibold text-ink-dim">
                  <span className="font-extrabold text-ink">Caption frame:</span>{" "}
                  <span>
                    {FRAME_LABELS[effectiveCaptionFrame]}
                    {style.frameStyle === "none" ? " (auto-enabled for mapped captions)" : ""}
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Caption frame style"
                  className="inline-flex items-center rounded-full border-[1.5px] border-ink bg-surface2 p-0.5"
                >
                  {(["bottom", "top", "box"] as const).map((frame) => {
                    const active = effectiveCaptionFrame === frame;
                    return (
                      <button
                        key={frame}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setStyle?.((s) => ({ ...s, frameStyle: frame }))}
                        className={`min-h-[24px] rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                          active ? "bg-ink text-bg" : "text-ink-dim hover:text-ink"
                        }`}
                      >
                        {FRAME_LABELS[frame]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {format === "pdf" && (
              <div
                data-testid="batch-pdf-controls"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface/80 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink-dim">
                    Vector PDF · exact mm
                  </span>
                  <div className="inline-flex flex-wrap items-center gap-1">
                    {PDF_WIDTH_PRESETS.map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setStyle?.((s) => ({ ...s, pdfWidthMm: mm }))}
                        aria-pressed={style.pdfWidthMm === mm}
                        className={`min-h-[26px] rounded-full border-[1.5px] px-2.5 py-0.5 font-mono text-micro font-bold transition-colors ${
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
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-ink-dim">
                  <input
                    type="checkbox"
                    checked={style.pdfCropMarks}
                    onChange={(e) =>
                      setStyle?.((s) => ({ ...s, pdfCropMarks: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--t-accent)]"
                  />
                  Crop marks + 3mm bleed
                </label>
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

        {parsed.rows.length > 0 && sampleRow && (
          <div
            data-testid="batch-live-proof"
            className="mt-4 flex flex-wrap items-center gap-3.5 rounded-[12px] border-[1.5px] border-ink bg-surface p-3 sm:flex-nowrap"
          >
            <div
              className={`flex w-[92px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] border border-line p-1.5 ${
                style.transparentBg ? "bg-checkerboard" : "bg-white"
              }`}
            >
              {sampleSvg ? (
                <div
                  role="img"
                  aria-label={`Live sample proof for row ${activeSampleIndex + 1}, ${sampleFilename}${sampleExtension}`}
                  className="w-full [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: sampleSvg }}
                />
              ) : (
                <div className="flex aspect-square w-full items-center justify-center text-danger">
                  <TriangleAlert size={22} aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="rounded border border-line bg-surface2 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-ink-dim">
                    Live sample proof
                  </span>
                  <span className="truncate font-mono text-[11.5px] font-bold text-ink">
                    ROW {activeSampleIndex + 1} OF {parsed.rows.length} · {sampleFilename}
                    {sampleExtension}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous row"
                    disabled={activeSampleIndex <= 0}
                    onClick={() => setSampleIndex((i) => Math.max(0, i - 1))}
                    className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-line bg-surface2 text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next row"
                    disabled={activeSampleIndex >= parsed.rows.length - 1}
                    onClick={() =>
                      setSampleIndex((i) => Math.min(parsed.rows.length - 1, i + 1))
                    }
                    className="flex h-6 w-6 items-center justify-center rounded-[6px] border border-line bg-surface2 text-ink transition-colors hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div
                className="mt-1.5 truncate font-mono text-[11.5px] font-medium text-ink-dim"
                title={
                  samplePayloadResult?.ok
                    ? samplePayloadResult.payload
                    : (sampleMatrixResult.error ?? "")
                }
              >
                {samplePayloadResult?.ok
                  ? samplePayloadResult.payload
                  : (sampleRow[
                      mapping.mode === "gs1"
                        ? (mapping.gs1GtinCol ?? mapping.payloadCol)
                        : mapping.payloadCol
                    ] || "(empty)")}
              </div>

              {sampleMatrixResult.error ? (
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] font-bold text-danger">
                  <TriangleAlert size={12} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{sampleMatrixResult.error}</span>
                </div>
              ) : (
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] font-bold text-ok">
                  <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-ok" />
                  <span className="truncate">
                    {sampleFormatSummary} · {sampleFrameSummary}
                  </span>
                </div>
              )}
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
