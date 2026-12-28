import { Copy, ExternalLink, Lock, TriangleAlert } from "lucide-react";
import { DEFAULT_STARTER_URL } from "../lib/payloads";
import { useToast } from "./ui";

function describeDestination(payload: string): {
  kind: "https" | "http" | "wifi" | "vcard" | "mailto" | "sms" | "tel" | "text";
  display: string;
  openHref: string | null;
  actionLabel: string;
} {
  const trimmed = payload.trim();
  if (/^https:\/\//i.test(trimmed)) {
    return {
      kind: "https",
      display: trimmed.replace(/^https:\/\//i, ""),
      openHref: trimmed,
      actionLabel: "When scanned, opens safe link",
    };
  }
  if (/^http:\/\//i.test(trimmed)) {
    return {
      kind: "http",
      display: trimmed,
      openHref: trimmed,
      actionLabel: "When scanned, opens unencrypted link",
    };
  }
  if (trimmed.startsWith("WIFI:")) {
    const ssidMatch = /S:((?:\\.|[^;])*)/.exec(trimmed);
    const ssid = ssidMatch ? ssidMatch[1].replace(/\\([\\;,:"])/g, "$1") : "Wi-Fi network";
    return {
      kind: "wifi",
      display: `Join Wi-Fi: ${ssid}`,
      openHref: null,
      actionLabel: "When scanned, joins Wi-Fi",
    };
  }
  if (trimmed.startsWith("BEGIN:VCARD")) {
    const fnMatch = /^FN:(.+)$/m.exec(trimmed);
    const name = fnMatch ? fnMatch[1].trim() : "Contact card";
    return {
      kind: "vcard",
      display: `Save contact: ${name}`,
      openHref: null,
      actionLabel: "When scanned, saves contact",
    };
  }
  if (trimmed.startsWith("mailto:")) {
    const rawAddr = trimmed.slice(7).split("?")[0] || trimmed;
    let display = rawAddr;
    try {
      display = decodeURIComponent(rawAddr);
    } catch {
      /* malformed percent-encoding — display raw address safely */
    }
    return {
      kind: "mailto",
      display,
      openHref: null,
      actionLabel: "When scanned, starts an email",
    };
  }
  if (trimmed.startsWith("SMSTO:")) {
    const parts = trimmed.split(":");
    return {
      kind: "sms",
      display: `Text ${parts[1] || "number"}`,
      openHref: null,
      actionLabel: "When scanned, opens a message",
    };
  }
  if (trimmed.startsWith("tel:")) {
    return {
      kind: "tel",
      display: `Call ${trimmed.slice(4)}`,
      openHref: null,
      actionLabel: "When scanned, dials phone",
    };
  }
  return {
    kind: "text",
    display: trimmed,
    openHref: null,
    actionLabel: "When scanned, shows text",
  };
}

export function QrDestinationBox({
  payload,
  onEditStep1,
}: {
  payload: string;
  onEditStep1?: () => void;
}) {
  const toast = useToast();
  if (!payload.trim()) return null;

  const info = describeDestination(payload);
  const isStarterExample = payload.trim() === DEFAULT_STARTER_URL;

  const copyPayload = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      toast("success", info.openHref ? "Link copied to clipboard" : "QR text copied to clipboard");
    } catch {
      toast("error", "Clipboard blocked — select and copy from Step 01 instead");
    }
  };

  return (
    <div
      data-testid="qr-destination-box"
      className="mx-4 mt-2.5 rounded-[11px] border-[1.5px] border-line bg-surface2/55 px-3.5 py-2.5 sm:mx-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          {info.kind === "https" ? (
            <Lock size={12} className="shrink-0 text-ok" aria-hidden="true" />
          ) : info.kind === "http" ? (
            <TriangleAlert size={12} className="shrink-0 text-warn" aria-hidden="true" />
          ) : null}
          {info.actionLabel}
        </span>
        {isStarterExample && (
          <button
            type="button"
            onClick={onEditStep1}
            className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-accent2/40 bg-accent2/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-accent2 hover:bg-accent2/20 lg:min-h-[26px]"
          >
            Example · Edit in Step 01
          </button>
        )}
      </div>

      <p
        title={payload}
        className="mt-1 truncate font-mono text-[12px] font-bold text-ink"
      >
        {info.display}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {info.openHref && (
          <a
            href={info.openHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-[1.5px] border-ink bg-surface px-3 py-1.5 text-[12px] font-extrabold text-ink shadow-brutal-sm transition-colors hover:bg-active-bg hover:text-active-ink lg:min-h-[34px]"
          >
            <ExternalLink size={13} aria-hidden="true" /> Open Link
          </a>
        )}
        <button
          type="button"
          onClick={copyPayload}
          className="inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-[1.5px] border-line bg-surface px-3 py-1.5 text-[12px] font-extrabold text-ink-dim transition-colors hover:border-ink hover:text-ink lg:min-h-[34px]"
        >
          <Copy size={13} aria-hidden="true" /> {info.openHref ? "Copy Link" : "Copy Text"}
        </button>
      </div>
    </div>
  );
}
