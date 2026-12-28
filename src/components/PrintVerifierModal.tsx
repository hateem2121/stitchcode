import { useEffect, useRef, useState } from "react";
import { Dialog as RadixDialog } from "radix-ui";
import { Camera, CircleCheck, ScanLine, TriangleAlert, Upload, X } from "lucide-react";
import { decodeQR } from "../lib/decode";

const MAX_PHOTO_BYTES = 20 * 1024 * 1024; // 20 MB
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

interface ParsedGs1 {
  gtin?: string;
  cpv?: string;
  lot?: string;
  serial?: string;
  expiry?: string;
}

function parseGs1Uri(value: string): ParsedGs1 | null {
  try {
    const url = new URL(value);
    const segs = url.pathname.split("/").filter(Boolean);
    const idx01 = segs.indexOf("01");
    if (idx01 < 0 || !segs[idx01 + 1]) return null;
    const out: ParsedGs1 = { gtin: decodeURIComponent(segs[idx01 + 1]) };
    for (let i = idx01 + 2; i + 1 < segs.length; i += 2) {
      const ai = segs[i];
      const val = decodeURIComponent(segs[i + 1]);
      if (ai === "22") out.cpv = val;
      else if (ai === "10") out.lot = val;
      else if (ai === "21") out.serial = val;
    }
    const exp = url.searchParams.get("17");
    if (exp) out.expiry = exp;
    return out;
  } catch {
    return null;
  }
}

export function PrintVerifierModal({
  open,
  onOpenChange,
  expectedPayload,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expectedPayload: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "match" | "mismatch" | "none" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const reqIdRef = useRef(0);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setPreviewUrl(null);
      setDecoded(null);
      setStatus("idle");
      setErrorMsg(null);
      setBusy(false);
    }
  }

  /* Automatically revokes any previous blob URL on replace, modal close, or unmount. */
  useEffect(() => {
    if (!previewUrl) return;
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    const reqRef = reqIdRef;
    return () => {
      reqRef.current++;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      reqIdRef.current++;
    }
  }, [open]);

  const inspectFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") && !IMAGE_EXT_RE.test(file.name)) {
      setStatus("error");
      setErrorMsg("Choose a photo (PNG, JPG, WebP) of your printed QR code.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setStatus("error");
      setErrorMsg("Photo file is too large — keep it under 20 MB.");
      return;
    }
    const reqId = ++reqIdRef.current;
    setBusy(true);
    setErrorMsg(null);
    setDecoded(null);
    const objUrl = URL.createObjectURL(file);
    setPreviewUrl(objUrl);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode image file"));
        el.src = objUrl;
      });
      if (reqId !== reqIdRef.current) return;
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 600) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      canvas.width = 0;
      canvas.height = 0;

      const value = await decodeQR(imageData);
      if (reqId !== reqIdRef.current) return;
      if (value === null) {
        setStatus("none");
      } else {
        setDecoded(value);
        setStatus(value === expectedPayload ? "match" : "mismatch");
      }
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : "Could not scan that photo.");
    } finally {
      if (reqId === reqIdRef.current) setBusy(false);
    }
  };

  const gs1 = decoded ? parseGs1Uri(decoded) : null;

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className="fixed inset-0 z-100 backdrop-blur-[2px]"
          style={{ background: "var(--t-backdrop)" }}
        />
        <RadixDialog.Content className="fixed left-1/2 top-1/2 z-100 w-[min(92vw,520px)] max-h-[88dvh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[16px] border-[1.5px] border-ink bg-surface p-5 shadow-brutal focus-visible:outline-hidden">
          <div className="flex items-start justify-between gap-3">
            <div>
              <RadixDialog.Title className="flex items-center gap-2 font-display text-[17px] font-black tracking-tight text-ink">
                <Camera size={17} className="text-accent2" aria-hidden="true" />
                Offline Print Verifier
              </RadixDialog.Title>
              <RadixDialog.Description className="mt-1 text-[12.5px] font-medium leading-snug text-ink-muted">
                Snap or upload a photo of your printed hangtag, label, or garment. Checked privately right on your device — nothing is ever uploaded.
              </RadixDialog.Description>
            </div>
            <RadixDialog.Close
              type="button"
              aria-label="Close print verifier"
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line text-ink-dim transition-colors hover:border-ink hover:text-ink lg:h-9 lg:w-9"
            >
              <X size={16} aria-hidden="true" />
            </RadixDialog.Close>
          </div>

          <div className="mt-4">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Upload or capture printed QR photo"
              className="hidden"
              onChange={(e) => {
                void inspectFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-ink/40 bg-surface2/60 px-4 py-6 text-center transition-colors hover:border-ink hover:bg-surface2 disabled:opacity-50"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full border-[1.5px] border-ink bg-accent text-accent-ink shadow-brutal-sm">
                <Upload size={17} aria-hidden="true" />
              </span>
              <span className="text-[13px] font-extrabold text-ink">
                {busy ? "Scanning photo locally…" : "Upload or snap a photo of your printed QR"}
              </span>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                PNG · JPG · WebP · Checked privately offline
              </span>
            </button>
          </div>

          {previewUrl && (
            <div className="mt-4 overflow-hidden rounded-[10px] border border-line bg-surface2/40 p-2">
              <img
                src={previewUrl}
                alt="Uploaded print proof photo"
                className="mx-auto max-h-48 rounded object-contain"
              />
            </div>
          )}

          {status !== "idle" && (
            <div
              role="status"
              className={`mt-4 rounded-[12px] border-[1.5px] p-3.5 text-[12px] ${
                status === "match"
                  ? "border-ok/50 bg-ok/10 text-ok"
                  : status === "mismatch"
                    ? "border-warn/50 bg-warn/10 text-warn"
                    : "border-danger/50 bg-danger/10 text-danger"
              }`}
            >
              <div className="flex items-start gap-2 font-bold">
                {status === "match" ? (
                  <CircleCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                ) : status === "none" ? (
                  <ScanLine size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                ) : (
                  <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[13px] font-extrabold">
                    {status === "match"
                      ? "Verified — printed QR matches your active code byte-for-byte!"
                      : status === "mismatch"
                        ? "QR scanned, but payload differs from your active code"
                        : status === "none"
                          ? "No readable QR found — try flatter lighting, sharper focus, or larger print size"
                          : errorMsg ?? "Could not scan photo"}
                  </p>
                  {decoded && (
                    <code className="block break-all rounded bg-surface/80 px-2 py-1 font-mono text-[11px] font-bold text-ink">
                      {decoded}
                    </code>
                  )}
                  {gs1 && (
                    <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-[8px] border border-line bg-surface p-2 font-mono text-[11px] text-ink">
                      {gs1.gtin && <div><span className="text-ink-muted">GTIN (01):</span> {gs1.gtin}</div>}
                      {gs1.cpv && <div><span className="text-ink-muted">CPV (22):</span> {gs1.cpv}</div>}
                      {gs1.lot && <div><span className="text-ink-muted">Lot (10):</span> {gs1.lot}</div>}
                      {gs1.serial && <div><span className="text-ink-muted">Serial (21):</span> {gs1.serial}</div>}
                      {gs1.expiry && <div><span className="text-ink-muted">Exp (17):</span> {gs1.expiry}</div>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
