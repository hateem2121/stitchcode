import { normalizeUrl, sanitizeText } from "./payloads";

const MAX_LAUNCH_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ShareTargetPayload {
  type: "url" | "text";
  value: string;
}

/**
 * Reads Web Share Target GET parameters (`?url=`, `?text=`, `?title=`) declared
 * in `public/manifest.webmanifest` and immediately strips the query string from
 * the browser URL bar so sensitive shared data is not left in address history.
 */
export function consumeShareTargetParams(
  search?: string,
  cleanUrl = true,
): ShareTargetPayload | null {
  if (typeof window === "undefined") return null;
  const rawSearch = search ?? window.location.search;
  if (!rawSearch || rawSearch === "?") return null;

  const params = new URLSearchParams(rawSearch);
  const rawUrl = params.get("url")?.trim() ?? "";
  const rawText = params.get("text")?.trim() ?? "";
  const rawTitle = params.get("title")?.trim() ?? "";

  if (!rawUrl && !rawText && !rawTitle) return null;

  if (cleanUrl && typeof window.history?.replaceState === "function") {
    try {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.hash}`,
      );
    } catch {
      /* ignore restricted history contexts */
    }
  }

  if (rawUrl) {
    const safe = normalizeUrl(rawUrl);
    if (safe) return { type: "url", value: safe };
  }

  // Some mobile OS share sheets put the URL inside `text` instead of `url`
  if (rawText) {
    if (/^https?:\/\/\S+$/i.test(rawText)) {
      const safe = normalizeUrl(rawText);
      if (safe) return { type: "url", value: safe };
    }
    const clean = sanitizeText(rawText).trim();
    if (clean) return { type: "text", value: clean };
  }

  if (rawTitle) {
    const clean = sanitizeText(rawTitle).trim();
    if (clean) return { type: "text", value: clean };
  }

  return null;
}

interface LaunchFileHandleLike {
  name?: string;
  getFile: () => Promise<File>;
}

interface LaunchParamsLike {
  files?: LaunchFileHandleLike[];
}

interface LaunchQueueLike {
  setConsumer: (consumer: (params: LaunchParamsLike) => void) => void;
}

/**
 * Wires up the PWA `file_handlers` manifest declaration (`.csv` / `.tsv`) via
 * `window.launchQueue`, passing opened spreadsheet text into Batch CSV mode.
 */
export function subscribeLaunchQueueFiles(
  onCsvLoaded: (filename: string, content: string) => void,
  onError?: (message: string) => void,
): void {
  if (typeof window === "undefined") return;
  const queue = (window as unknown as { launchQueue?: LaunchQueueLike }).launchQueue;
  if (!queue || typeof queue.setConsumer !== "function") return;

  queue.setConsumer((launchParams) => {
    const handles = launchParams?.files;
    if (!handles || handles.length === 0) return;
    void (async () => {
      try {
        const handle = handles[0];
        const file = await handle.getFile();
        if (!/\.(csv|tsv)$/i.test(file.name) && !file.type.includes("csv") && !file.type.includes("tab-separated")) {
          onError?.("Only .csv or .tsv spreadsheet files can open in Batch Studio.");
          return;
        }
        if (file.size > MAX_LAUNCH_FILE_BYTES) {
          onError?.("Spreadsheet file is too large — keep it under 5 MB.");
          return;
        }
        const content = await file.text();
        onCsvLoaded(file.name, content);
      } catch {
        onError?.("Couldn't open that spreadsheet file.");
      }
    })();
  });
}
