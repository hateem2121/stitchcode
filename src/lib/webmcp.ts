/**
 * Progressive-enhancement WebMCP (2026 browser modelContext) tool registration.
 *
 * Exposes 100% local, zero-network QR generation, GS1 Digital Link construction,
 * and ISO/IEC 15415:2024 scan-safety grading tools to browser-embedded AI agents
 * without ever transmitting user data over the network. Safely no-ops on browsers
 * without `navigator.modelContext` or `document.modelContext`.
 */
import { contrastRatio, createMatrix, luminance, renderSVG, type ECLevel } from "./qr";
import { buildGs1DigitalLink, hasDangerousUriScheme, validateGs1Fields } from "./payloads";
import { computeIso15415Grade } from "./isoGrade";
import { clampExportPx, DEFAULT_STYLE, exportMargin, toExportRenderOptions } from "./style";

export interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown> | unknown;
}

interface ModelContextLike {
  registerTool?: (tool: WebMcpToolDefinition) => void;
}

function getModelContext(): ModelContextLike | null {
  if (typeof navigator !== "undefined") {
    const navCtx = (navigator as Navigator & { modelContext?: ModelContextLike }).modelContext;
    if (navCtx && typeof navCtx.registerTool === "function") return navCtx;
  }
  if (typeof document !== "undefined") {
    const docCtx = (document as Document & { modelContext?: ModelContextLike }).modelContext;
    if (docCtx && typeof docCtx.registerTool === "function") return docCtx;
  }
  return null;
}

function parseEc(raw: unknown): ECLevel {
  return raw === "L" || raw === "M" || raw === "Q" || raw === "H" ? raw : "M";
}

function parseHex(raw: unknown, fallback: string): string {
  return typeof raw === "string" && /^#[0-9a-f]{6}$/i.test(raw.trim()) ? raw.trim() : fallback;
}

export function buildWebMcpTools(): readonly WebMcpToolDefinition[] {
  return [
    {
      name: "generate_qr_svg",
      description:
        "Generate a 100% local, compact vector SVG QR code and ISO 18004 matrix summary directly in the browser with zero network calls.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["payload"],
        properties: {
          payload: {
            type: "string",
            minLength: 1,
            maxLength: 2953,
            description: "Text, URL, Wi-Fi string, vCard, or GS1 Digital Link URI to encode.",
          },
          ec: {
            type: "string",
            enum: ["L", "M", "Q", "H"],
            description: "ISO 18004 error-correction level (default M).",
          },
          fg: {
            type: "string",
            pattern: "^#[0-9a-fA-F]{6}$",
            description: "Foreground ink hex color (default #1c1c1a).",
          },
          bg: {
            type: "string",
            pattern: "^#[0-9a-fA-F]{6}$",
            description: "Background paper hex color (default #ffffff).",
          },
          margin: {
            type: "integer",
            minimum: 4,
            maximum: 10,
            description: "Quiet-zone margin in modules (minimum 4).",
          },
          sizePx: {
            type: "integer",
            minimum: 256,
            maximum: 4096,
            description: "Output SVG pixel dimension (default 1024).",
          },
        },
      },
      execute: (args) => {
        const payload = typeof args.payload === "string" ? args.payload.trim() : "";
        if (!payload) {
          return { ok: false, error: "payload must be a non-empty string" };
        }
        if (hasDangerousUriScheme(payload)) {
          return { ok: false, error: "Unsafe URI scheme blocked (javascript/vbscript/html data URI)" };
        }
        const ec = parseEc(args.ec);
        const fg = parseHex(args.fg, DEFAULT_STYLE.fg);
        const bg = parseHex(args.bg, DEFAULT_STYLE.bg);
        const margin = exportMargin(typeof args.margin === "number" ? args.margin : 4);
        const sizePx = clampExportPx(typeof args.sizePx === "number" ? args.sizePx : 1024);
        try {
          const matrix = createMatrix(payload, ec);
          const svg = renderSVG(
            matrix,
            toExportRenderOptions(
              { ...DEFAULT_STYLE, fg, bg, ec, margin },
              null,
              0,
            ),
            sizePx,
          );
          return {
            ok: true,
            version: matrix.version,
            modules: matrix.size,
            ec,
            contrastRatio: Number(contrastRatio(fg, bg).toFixed(2)),
            svg,
          };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Failed to encode QR matrix",
          };
        }
      },
    },
    {
      name: "build_gs1_digital_link",
      description:
        "Validate GS1 GTIN check digits and strict calendar expiry dates locally and build a canonical Sunrise 2027 GS1 Digital Link 1.6/1.7 URI.",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["domain", "gtin"],
        properties: {
          domain: { type: "string", minLength: 1, description: "Resolver hostname (e.g. id.example.com)." },
          gtin: { type: "string", minLength: 8, description: "GTIN-8, GTIN-12, GTIN-13, or GTIN-14." },
          cpv: { type: "string", description: "Optional Consumer Product Variant (AI 22)." },
          lot: { type: "string", description: "Optional Batch/Lot number (AI 10)." },
          serial: { type: "string", description: "Optional Serial number (AI 21)." },
          expiry: { type: "string", description: "Optional expiry date in YYYY-MM-DD or YYMMDD (AI 17)." },
        },
      },
      execute: (args) => {
        const gs1 = {
          domain: typeof args.domain === "string" ? args.domain : "",
          gtin: typeof args.gtin === "string" ? args.gtin : "",
          cpv: typeof args.cpv === "string" ? args.cpv : "",
          lot: typeof args.lot === "string" ? args.lot : "",
          serial: typeof args.serial === "string" ? args.serial : "",
          expiry: typeof args.expiry === "string" ? args.expiry : "",
        };
        const validation = validateGs1Fields(gs1);
        const errors = Object.values(validation);
        if (errors.length > 0) {
          return { ok: false, errors: validation, uri: "" };
        }
        return {
          ok: true,
          errors: {},
          uri: buildGs1DigitalLink(gs1),
        };
      },
    },
    {
      name: "verify_qr_safety",
      description:
        "Run offline ISO 18004 & ISO/IEC 15415:2024 print-quality grading on a QR payload and print parameters (contrast, polarity, X-dimension, quiet zone, dot gain).",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["payload"],
        properties: {
          payload: { type: "string", minLength: 1, maxLength: 2953, description: "Payload to evaluate." },
          ec: { type: "string", enum: ["L", "M", "Q", "H"], description: "Error correction level (default M)." },
          fg: { type: "string", pattern: "^#[0-9a-fA-F]{6}$", description: "Ink hex color." },
          bg: { type: "string", pattern: "^#[0-9a-fA-F]{6}$", description: "Paper/substrate hex color." },
          margin: { type: "integer", minimum: 0, maximum: 10, description: "Quiet-zone modules (default 4)." },
          dotGain: { type: "number", minimum: 0, maximum: 0.12, description: "Dot-gain inset ratio 0..0.12." },
          widthMm: { type: "number", minimum: 10, maximum: 500, description: "Printed width in mm (default 50)." },
        },
      },
      execute: (args) => {
        const payload = typeof args.payload === "string" ? args.payload.trim() : "";
        if (!payload) return { ok: false, error: "payload must be non-empty" };
        const ec = parseEc(args.ec);
        const fg = parseHex(args.fg, DEFAULT_STYLE.fg);
        const bg = parseHex(args.bg, DEFAULT_STYLE.bg);
        const margin = typeof args.margin === "number" ? Math.max(0, Math.min(10, Math.round(args.margin))) : 4;
        const dotGain = typeof args.dotGain === "number" ? Math.max(0, Math.min(0.12, args.dotGain)) : 0;
        const widthMm = typeof args.widthMm === "number" ? Math.max(10, Math.min(500, args.widthMm)) : 50;
        try {
          const matrix = createMatrix(payload, ec);
          const ratio = contrastRatio(fg, bg);
          const inverted = luminance(fg) >= luminance(bg);
          const iso = computeIso15415Grade({
            matrix,
            style: { ...DEFAULT_STYLE, fg, bg, ec, margin, dotGain, pdfWidthMm: widthMm },
            substrateId: "white",
            substrateColor: bg,
            targetWidthMm: widthMm,
            decodeStatus: "pass",
          });
          return {
            ok: iso.letter !== "F" && !inverted && margin >= 4,
            version: matrix.version,
            modules: matrix.size,
            contrastRatio: Number(ratio.toFixed(2)),
            inverted,
            isoGrade: iso.letter,
            score: iso.score,
            metrics: iso.metrics,
          };
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : "Payload exceeds capacity",
          };
        }
      },
    },
  ];
}

let registered = false;

/** Register all offline StitchCode WebMCP tools if supported by the current browser. */
export function registerWebMcpTools(): boolean {
  if (registered) return true;
  const ctx = getModelContext();
  if (!ctx?.registerTool) return false;
  try {
    for (const tool of buildWebMcpTools()) {
      ctx.registerTool(tool);
    }
    registered = true;
    return true;
  } catch {
    return false;
  }
}

export function __resetWebMcpForTests(): void {
  registered = false;
}
