import { CircleCheck, Ruler, TriangleAlert } from "lucide-react";
import type { PrintRulerPreset } from "../lib/useScanVerification";

export function PrintRulerBar({
  minSafePrintCm,
  presets,
  activeWidthMm,
  proMode,
  onSelectWidthMm,
}: {
  minSafePrintCm: number;
  presets: PrintRulerPreset[];
  activeWidthMm: number;
  proMode: boolean;
  onSelectWidthMm?: (mm: number) => void;
}) {
  return (
    <div
      data-testid="print-ruler-bar"
      className="mx-4 mt-2 rounded-[11px] border border-line bg-surface px-3.5 py-2 sm:mx-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          <Ruler size={12} aria-hidden="true" /> Real-size print check
        </span>
        <span className="font-mono text-[11px] font-extrabold text-ink">
          Min safe: {minSafePrintCm.toFixed(1)} cm
        </span>
      </div>

      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {presets.map((p) => {
          const isSelected = proMode && Math.round(activeWidthMm) === p.widthMm;
          const toneCls =
            p.status === "ok"
              ? "border-ok/40 bg-ok/10 text-ok"
              : p.status === "warn"
                ? "border-warn/45 bg-warn/10 text-warn"
                : "border-danger/45 bg-danger/10 text-danger";

          const content = (
            <>
              <span className="flex items-center justify-center gap-1 text-[11.5px] font-extrabold leading-none">
                {p.status === "ok" ? (
                  <CircleCheck size={12} className="shrink-0" aria-hidden="true" />
                ) : (
                  <TriangleAlert size={12} className="shrink-0" aria-hidden="true" />
                )}
                {p.label}
              </span>
              <span
                className={`mt-0.5 block font-mono text-[11px] font-bold ${
                  isSelected ? "text-active-ink" : "text-ink"
                }`}
              >
                {p.widthCm.toFixed(1)} cm
              </span>
            </>
          );

          if (proMode && onSelectWidthMm) {
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectWidthMm(p.widthMm)}
                className={`flex min-h-[44px] cursor-pointer flex-col items-center justify-center rounded-[8px] border-[1.5px] px-1.5 py-1 text-center transition-colors lg:min-h-[38px] ${
                  isSelected ? "border-ink bg-active-bg text-active-ink" : `${toneCls} hover:border-ink`
                }`}
              >
                {content}
              </button>
            );
          }

          return (
            <div
              key={p.id}
              className={`flex min-h-[38px] flex-col items-center justify-center rounded-[8px] border px-1.5 py-1 text-center ${toneCls}`}
            >
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
