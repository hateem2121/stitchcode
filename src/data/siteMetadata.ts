import {
  BATCH_FORMATS,
  BATCH_MAX_ROWS,
  CTA_PRESETS,
  MAX_EXPORT_PX,
  MAX_PRINT_WIDTH_MM,
  MIN_EXPORT_MARGIN,
  MIN_EXPORT_PX,
  MIN_PRINT_WIDTH_MM,
} from "../lib/capabilities.ts";

function formatOrList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

const BATCH_FORMATS_TEXT = formatOrList(BATCH_FORMATS.map((fmt) => fmt.toUpperCase()));
const CTA_PRESETS_TEXT = CTA_PRESETS.join(", ");

interface FaqItem {
  readonly q: string;
  readonly a: string;
}

interface SitemapEntry {
  readonly path: string;
  readonly lastmod?: string;
  readonly changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  readonly priority?: string;
}

export interface CapabilityItem {
  readonly id: string;
  readonly tier: "studio" | "pro";
  readonly title: string;
  readonly summary: string;
  readonly featureListEntry: string;
  readonly studioSummaryTitle?: string;
  readonly studioSummaryDetail?: string;
}

export interface PayloadFormatItem {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly tier: "studio" | "pro";
}

export interface ExportFormatItem {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly tier: "studio" | "pro";
}

export interface UseCaseItem {
  readonly title: string;
  readonly summary: string;
  readonly detail: string;
}

export interface PrimaryNavLink {
  readonly label: string;
  readonly href: string;
}

export interface FooterLinkItem {
  readonly label: string;
  readonly href: string;
  readonly rel: string;
  readonly group: "entity" | "docs";
}

export const DEFAULT_SITE_URL = "https://run-apparel.github.io/stitchcode/";

const ORGANIZATION_PROFILE_URL = "https://github.com/RUN-APPAREL";
const REPOSITORY_URL = `${ORGANIZATION_PROFILE_URL}/stitchcode`;

export const DOC_URLS = {
  howItWorks: `${REPOSITORY_URL}/blob/main/docs/HOW_IT_WORKS.md`,
  scanSafety: `${REPOSITORY_URL}/blob/main/docs/SCAN_SAFETY.md`,
  selfHosting: `${REPOSITORY_URL}/blob/main/docs/SELF_HOSTING.md`,
} as const;

export const PRIMARY_NAV_LINKS: readonly PrimaryNavLink[] = [
  { label: "Make a code", href: "#studio" },
  { label: "Tips", href: "#checklist" },
  { label: "Inside a code", href: "#anatomy" },
  { label: "Questions", href: "#faq" },
] as const;

export const ORGANIZATION = {
  name: "RUN-APPAREL",
  url: DEFAULT_SITE_URL,
  description:
    "Sportswear, apparel manufacturing, and print production software studio building offline QR code prepress, GS1 Digital Link, and garment labeling tools.",
  contactUrl: `${REPOSITORY_URL}/issues`,
  sameAs: [ORGANIZATION_PROFILE_URL],
  knowsAbout: [
    "QR code prepress",
    "ISO 18004",
    "ISO/IEC 15415:2024 dot-gain compensation",
    "GS1 Digital Link",
    "Apparel labeling",
    "Garment hangtags and textile care labels",
    "Digital Product Passports (DPP)",
  ],
  brand: {
    name: "RUN STITCHCODE",
    alternateName: "Stitchcode QR Code Studio",
  },
} as const;

const SITE_INFO = {
  name: "RUN STITCHCODE — QR Code Studio",
  shortName: "RUN STITCHCODE",
  alternateName: "Stitchcode QR Code Studio",
  description:
    "RUN STITCHCODE — a 100% offline QR code studio. Stitch a logo into the matrix, proof it on real print materials, and export crisp PNG, vector SVG, press-ready Vector PDF, EPS 3.0, or batch ZIPs.",
  inLanguage: "en",
  repositoryUrl: REPOSITORY_URL,
  licenseUrl: `${REPOSITORY_URL}/blob/main/LICENSE`,
} as const;

export const FOOTER_ENTITY_LINKS: readonly FooterLinkItem[] = [
  {
    label: ORGANIZATION.name,
    href: ORGANIZATION.sameAs[0],
    rel: "me noopener noreferrer",
    group: "entity",
  },
  {
    label: "GitHub",
    href: SITE_INFO.repositoryUrl,
    rel: "noopener noreferrer",
    group: "entity",
  },
  {
    label: "Issues",
    href: ORGANIZATION.contactUrl,
    rel: "noopener noreferrer",
    group: "entity",
  },
  {
    label: "MIT License",
    href: SITE_INFO.licenseUrl,
    rel: "noopener noreferrer",
    group: "entity",
  },
] as const;

export const FOOTER_DOC_LINKS: readonly FooterLinkItem[] = [
  {
    label: "How It Works",
    href: DOC_URLS.howItWorks,
    rel: "noopener noreferrer",
    group: "docs",
  },
  {
    label: "Scan Safety",
    href: DOC_URLS.scanSafety,
    rel: "noopener noreferrer",
    group: "docs",
  },
  {
    label: "Self-Hosting",
    href: DOC_URLS.selfHosting,
    rel: "noopener noreferrer",
    group: "docs",
  },
] as const;

export const PAYLOAD_FORMATS: readonly PayloadFormatItem[] = [
  { id: "url", name: "Link (URL)", detail: "Web links and landing pages", tier: "studio" },
  { id: "text", name: "Text", detail: "Plain UTF-8 notes and identifiers", tier: "studio" },
  { id: "wifi", name: "Wi-Fi", detail: "SSID, security type, and password", tier: "studio" },
  { id: "vcard", name: "Contact Card (vCard)", detail: "Name, organization, phone, email, and URL", tier: "studio" },
  { id: "email", name: "Email", detail: "mailto link with subject and body", tier: "studio" },
  { id: "sms", name: "SMS / Message", detail: "Phone number with prefilled message", tier: "studio" },
  { id: "phone", name: "Phone Number", detail: "Direct tel: dialer payload", tier: "studio" },
  {
    id: "gs1",
    name: "GS1 Digital Link 1.6/1.7 (Print Pro)",
    detail:
      "8th payload tab built for Sunrise 2027 with GTIN-8/12/13/14 check-digit validation, strict calendar validation for expiry dates (YYYY-MM-DD / YYMMDD), canonical /01/<GTIN-14>/22/<CPV>/10/<LOT>/21/<SERIAL>?17=<YYMMDD> URI builder, and one-tap Garment hangtag starter",
    tier: "pro",
  },
] as const;

export const EXPORT_FORMATS: readonly ExportFormatItem[] = [
  {
    id: "svg",
    name: "Compact Vector SVG & Copy SVG",
    detail:
      "Resolution-independent true vector SVG with merged contiguous dark-module paths, one-click Copy SVG clipboard export, transparent paper support, and even-odd hollow finder rings ready for Illustrator, Figma, or Inkscape.",
    tier: "studio",
  },
  {
    id: "png",
    name: "High-Resolution PNG",
    detail: `Crisp raster exports from ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px (up to ${MAX_EXPORT_PX}×${MAX_EXPORT_PX} px) with 300-DPI physical size guidance.`,
    tier: "studio",
  },
  {
    id: "proof",
    name: "Print Proof Sheet",
    detail: "Crop-marked, true-size proof sheet enforcing a 2 cm minimum print width for physical scanner sign-off.",
    tier: "studio",
  },
  {
    id: "pdf",
    name: "Zero-Dependency Vector PDF 1.4 (Print Pro)",
    detail: `Pure TypeScript vector PDF 1.4 writer with exact-millimetre MediaBox/TrimBox (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm), optional 3 mm bleed, 8 registration crop marks, even-odd hollow finders, merged module paths, and Helvetica-Bold captions.`,
    tier: "pro",
  },
  {
    id: "eps",
    name: "Zero-Dependency Vector EPS 3.0 (Print Pro)",
    detail: `Pure TypeScript vector EPS 3.0 (EPSF-3.0) writer for RIPs and apparel prepress with exact-millimetre trim (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm), optional 3 mm bleed, 8 registration crop marks, even-odd hollow finders, merged module paths, and Helvetica-Bold captions.`,
    tier: "pro",
  },
  {
    id: "batch",
    name: "Offline Batch CSV/TSV to ZIP (Print Pro)",
    detail: `Generate up to ${BATCH_MAX_ROWS} QR codes locally (${BATCH_FORMATS_TEXT}, including Batch EPS) into a DEFLATE ZIP archive with raw URL or GS1 Digital Link mapping (including CPV and calendar-validated expiry parity), logo raster caching, optional live decode verification, and formula-safe manifest.csv.`,
    tier: "pro",
  },
] as const;

export const CAPABILITIES: readonly CapabilityItem[] = [
  {
    id: "offline",
    tier: "studio",
    title: "100% Offline & Privacy-First Architecture",
    summary:
      "Zero server requests, zero accounts, zero telemetry. Fonts and the local ZXing-WASM decoder travel inside the app as an installable PWA, Docker/nginx container with strict CSP (`script-src 'self' 'wasm-unsafe-eval' blob:`), or cross-platform Electron desktop app (Windows, macOS, Linux).",
    featureListEntry:
      "100% offline client-side QR code generation and local ZXing-WASM decoding with zero server uploads",
  },
  {
    id: "stitch-inlay",
    tier: "studio",
    title: "Logo Stitching, Inlay & Transparent Paper",
    summary:
      'Embed brand marks either behind the QR lattice ("Behind the code" 3x fine dithered, halftone, or crisp pattern) or inlaid into data modules ("Into the code" with Reed-Solomon block budget tracking) while strictly protecting ISO 18004 functional patterns, with transparent paper support and even-odd hollow finders.',
    featureListEntry:
      "Logo stitching and inlay with protected ISO 18004 functional patterns, transparent paper, and hollow finders",
  },
  {
    id: "verification",
    tier: "studio",
    title: "ISO 18004 Verification & Live Decode",
    summary: `Evaluates Reed-Solomon error correction capacity (L/M/Q/H), weakest-block codeword damage budget, quiet-zone width (>= ${MIN_EXPORT_MARGIN} modules), foreground/background polarity and contrast, and decodes the rendered code live using a bundled local barcode decoder with one-click "Fix it for me" recovery.`,
    featureListEntry:
      "Live local-decoder verification and ISO 18004 Reed-Solomon scan-safety diagnostics",
  },
  {
    id: "substrates",
    tier: "studio",
    title: "Textile & Print Substrate Proofing",
    summary:
      "Preview QR codes directly on White paper, Kraft (brown paper), Knit (soft fabric), Cotton (t-shirt fabric), and Nylon (jacket fabric), with a print-shop loupe magnifier, 300-DPI physical size readout, and crop-marked print proof sheet enforcing a 2 cm minimum print size.",
    featureListEntry:
      "Textile and print substrate proofing on paper, kraft, knit, cotton, and nylon with 300-DPI readout and loupe",
  },
  {
    id: "recent-builds",
    tier: "studio",
    title: "Labeled & Pinned Recent Builds",
    summary:
      "Save, label, and pin recent QR builds locally inside an encrypted IndexedDB vault with eviction protection so key production templates stay pinned at the top.",
    featureListEntry:
      "Labeled and pinned recent builds stored locally in an encrypted IndexedDB vault with eviction protection",
  },
  {
    id: "payloads-gs1",
    tier: "pro",
    title: "Eight Payload Formats & GS1 Digital Link 1.6/1.7 (Print Pro)",
    summary:
      "Supports 8 payload types: URL/Link, Text, Wi-Fi, vCard/Contact, Email, SMS, Phone, plus GS1 Digital Link 1.6/1.7 (8th payload tab, Sunrise 2027 ready) with GTIN-8/12/13/14 check-digit validation, strict GS1 calendar validation for expiry dates, canonical /01/<GTIN-14>/22/<CPV>/10/<LOT>/21/<SERIAL>?17=<YYMMDD> URI builder with Batch GS1 CPV and expiry parity, and one-tap Garment hangtag starter.",
    featureListEntry:
      "Eight payload formats: URL, text, Wi-Fi, vCard, email, SMS, phone, and GS1 Digital Link 1.6/1.7 (Sunrise 2027) with strict calendar validation and Batch GS1 CPV and expiry parity",
    studioSummaryTitle: "Retail hangtag barcodes (GS1)",
    studioSummaryDetail:
      "8th tab for Sunrise 2027 hangtags (GS1 Digital Link 1.6/1.7, CPV, lot/serial & expiry)",
  },
  {
    id: "dot-gain",
    tier: "pro",
    title: "ISO/IEC 15415:2024 Dot-Gain Compensation (Print Pro)",
    summary:
      "Adjustable 0–12% dark-module inset compensating for physical ink bleed on screen printing, knitwear, cotton, and flexo presses, verified in real time by round-trip barcode decoding.",
    featureListEntry:
      "ISO/IEC 15415:2024 dot-gain compensation (0 to 12%) for screen printing, knitwear, cotton, and flexo",
    studioSummaryTitle: "Ink-spread tuning for fabric",
    studioSummaryDetail: "ISO/IEC 15415:2024 dot-gain (0–12%) for cotton, knitwear & screen prints",
  },
  {
    id: "cta-frames",
    tier: "pro",
    title: "CTA Frames, Colors & Presets (Print Pro)",
    summary: `Configurable None, Bottom, Top, and Box call-to-action frame strips placed strictly outside the ${MIN_EXPORT_MARGIN}-module quiet zone, with independent frame fill and caption ink colors, one-click CTA presets (${CTA_PRESETS_TEXT}), and live WCAG 4.5:1 contrast checks.`,
    featureListEntry: `CTA frames (None, Bottom, Top, Box) outside the ${MIN_EXPORT_MARGIN}-module quiet zone with independent frame/caption colors, CTA presets (${CTA_PRESETS_TEXT}), and contrast checks`,
    studioSummaryTitle: "CTA frames & presets",
    studioSummaryDetail: `Independent frame/caption colors, ${CTA_PRESETS.length} presets & contrast checks outside the ${MIN_EXPORT_MARGIN}-module quiet zone`,
  },
  {
    id: "vector-pdf",
    tier: "pro",
    title: "Production Exports: SVG, PNG, Vector PDF 1.4 & EPS 3.0 (Print Pro)",
    summary: `Export compact merged-path vector SVG with Copy SVG clipboard export, ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px PNG sizing, crop-marked print proof sheets, exact-millimetre Vector PDF 1.4, and Vector EPS 3.0 (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm trim, optional 3 mm bleed and 8 registration crop marks).`,
    featureListEntry: `Compact vector SVG with Copy SVG, ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px PNG, print proof sheet, and zero-dependency Vector PDF 1.4 & EPS 3.0 (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm trim, 3 mm bleed, 8 crop marks)`,
    studioSummaryTitle: "Print-shop PDF & EPS files",
    studioSummaryDetail: `Vector PDF 1.4 & EPS 3.0 (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm trim, 3 mm bleed, 8 crop marks, Copy SVG & ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px PNG)`,
  },
  {
    id: "batch-zip",
    tier: "pro",
    title: "Offline Batch CSV/TSV to ZIP Generation (Print Pro)",
    summary: `Generate up to ${BATCH_MAX_ROWS} QR codes locally from CSV or TSV spreadsheets into a DEFLATE ZIP archive (${BATCH_FORMATS_TEXT}, including Batch EPS) with raw URL or GS1 Digital Link mapping (CPV and calendar-validated expiry parity), logo raster caching, optional decode verification, and formula-safe manifest.csv.`,
    featureListEntry: `Offline Batch CSV/TSV to ZIP generation up to ${BATCH_MAX_ROWS} codes (${BATCH_FORMATS_TEXT}, including Batch EPS) with Batch GS1 CPV and expiry parity and formula-safe manifest.csv`,
    studioSummaryTitle: "Offline CSV/TSV batch to ZIP",
    studioSummaryDetail: `Up to ${BATCH_MAX_ROWS} codes (${BATCH_FORMATS_TEXT}) with GS1 CPV/expiry parity & manifest.csv`,
  },
] as const;

export const PRINT_PRO_CAPABILITIES: readonly CapabilityItem[] = CAPABILITIES.filter(
  (item) => item.tier === "pro",
);

export const B2B_USE_CASES: readonly UseCaseItem[] = [
  {
    title: "Garment Hangtags & Packaging",
    summary:
      "Garment hangtags, woven or heat-transfer care labels, and neck-label branding with embedded team marks, GS1 Digital Link URIs, CTA frames, and press-ready Vector PDF 1.4 or EPS 3.0.",
    detail:
      "Generate branded, scannable hangtag QR codes on white or kraft stock with GS1 Digital Link 1.6/1.7 (Sunrise 2027), CTA frames with custom colors and presets, and exact-mm Vector PDF 1.4 or EPS 3.0 exports with 3 mm bleed and crop marks.",
  },
  {
    title: "Woven, Printed & Heat-Transfer Care Labels",
    summary:
      "Woven, screen-printed, and heat-transfer care labels compensated with ISO/IEC 15415:2024 dot-gain (0–12%) and proofed on cotton, knit, and nylon substrates.",
    detail:
      "Proof high-error-correction QR codes on cotton, knit, and nylon substrates while applying ISO/IEC 15415:2024 dot-gain compensation (0–12%) for wash-resistant scannability.",
  },
  {
    title: "Digital Product Passports (DPP) & Batch Traceability",
    summary: `Digital Product Passports (DPP), serialized SKU batch runs (up to ${BATCH_MAX_ROWS} codes from CSV/TSV to ZIP in ${BATCH_FORMATS_TEXT}), and factory-floor carton/polybag labeling without internet dependency.`,
    detail: `Create serialized or batch-level QR artwork offline (up to ${BATCH_MAX_ROWS} codes per CSV/TSV to ZIP run, including Batch EPS and Batch GS1 CPV/expiry mapping) on factory-floor workstations without exposing proprietary SKUs, GTINs, or URLs to third-party SaaS generators.`,
  },
  {
    title: "Teamwear & Merchandise Authentication",
    summary:
      "Sportswear authentication, fan engagement, and event teamwear QR proofs tested on knit, cotton, and nylon substrates before press runs.",
    detail:
      "Stitch club crests or sportswear brand marks directly into high-contrast QR matrices while preserving instant smartphone decode reliability.",
  },
] as const;

const SOFTWARE_INFO = {
  name: "RUN STITCHCODE",
  alternateName: "Stitchcode QR Code Studio",
  applicationCategory: "DesignApplication",
  operatingSystem: "Web, Windows, macOS, Linux",
  browserRequirements:
    "Requires a modern web browser with JavaScript, HTML5 Canvas, and WebAssembly support",
  keywords: `QR code generator, offline QR code studio, logo QR code, SVG QR code, Copy SVG, EPS 3.0 QR code, Batch EPS, ${MAX_EXPORT_PX}px PNG QR code, CTA frames, ISO 18004, GS1 Digital Link, apparel hangtag QR, textile proofing, print proof sheet`,
  featureList: CAPABILITIES.map((c) => c.featureListEntry),
} as const;

export const FAQS: readonly FaqItem[] = [
  {
    q: "Are my codes generated on a server?",
    a: "No. Everything happens right in your browser — building, styling and saving. Nothing you type is ever sent anywhere, which is also why the whole tool keeps working with no internet.",
  },
  {
    q: "How big can I print my code?",
    a: `As large as you like. The SVG export is true vector (alongside Print Pro Vector PDF 1.4 and EPS 3.0), so a billboard is as sharp as a business card. For PNG, pick from ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px (up to ${MAX_EXPORT_PX}px for large-format work) and check the 300-DPI size readout under the proof.`,
  },
  {
    q: "How does my picture get into the code?",
    a: "Two ways, and it's never just pasted on top. 'Behind the code' turns your picture into a soft pattern, then redraws the whole code over it — every dark dot and every light dot — so your picture peeks through the gaps of the code's own lattice and nothing important is ever covered. It's safe at any size, even filling the entire code. 'Into the code' lets your picture take the place of some of the code's dots, which looks bolder, so keep it under about a quarter of the code. Either way, the app scans your code back with a real decoder as you build, so you always know it works before you print.",
  },
  {
    q: "Why does the app want a light background?",
    a: "Phone cameras are built to read a dark code on a light background. A light code on a dark background fails on a lot of real phones, so the scan report warns you about it.",
  },
  {
    q: "What's the blank border for?",
    a: "It's the empty space that shows a scanner exactly where the code begins. It needs to be at least four squares wide — the app measures yours as you build and warns you the moment it gets too thin.",
  },
];

const SITEMAP_ENTRIES: readonly SitemapEntry[] = [
  {
    path: "/",
    changefreq: "weekly",
    priority: "1.0",
  },
];

/**
 * Normalize a configured canonical site origin so it always ends with a single
 * trailing slash. Empty, whitespace-only, or slash-only values fall back to
 * {@link DEFAULT_SITE_URL}.
 */
export function normalizeSiteUrl(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  return trimmed ? `${trimmed}/` : DEFAULT_SITE_URL;
}

export type AiManifestLink = {
  readonly rel: "alternate";
  readonly type: "text/plain";
  readonly title: string;
  readonly href: string;
};

export type ArdLink = {
  readonly rel: "ard";
  readonly type: "application/json";
  readonly href: string;
};

/**
 * Joins a relative asset path onto the normalized canonical site URL with a
 * single slash separator.
 */
export function resolveSiteAssetUrl(assetPath: string, rawSiteUrl?: string | null): string {
  const cleanAsset = assetPath.trim().replace(/^\/+/, "");
  return `${normalizeSiteUrl(rawSiteUrl)}${cleanAsset}`;
}

/**
 * Returns true when running inside the packaged Electron custom `app:` scheme.
 */
export function isElectronAppProtocol(protocol?: string | null): boolean {
  return typeof protocol === "string" && protocol.trim().toLowerCase() === "app:";
}

/**
 * Builds the single-source footer links for entity/project and documentation
 * destinations, appending web-only `llms.txt` and `llms-full.txt` links unless
 * omitted (for example in Electron `app:` builds where those files are excluded).
 */
export function buildFooterLinks(
  rawSiteUrl?: string | null,
  options: { includeAiManifests?: boolean } = {},
): readonly FooterLinkItem[] {
  const includeAiManifests = options.includeAiManifests ?? true;
  const baseLinks: FooterLinkItem[] = [...FOOTER_ENTITY_LINKS, ...FOOTER_DOC_LINKS];
  if (!includeAiManifests) {
    return baseLinks;
  }
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  return [
    ...baseLinks,
    {
      label: "llms.txt",
      href: resolveSiteAssetUrl("llms.txt", siteUrl),
      rel: "noopener noreferrer",
      group: "docs",
    },
    {
      label: "llms-full.txt",
      href: resolveSiteAssetUrl("llms-full.txt", siteUrl),
      rel: "noopener noreferrer",
      group: "docs",
    },
  ];
}

/**
 * Builds HTML `<link rel="alternate" type="text/plain">` attribute descriptors
 * for the generated `llms.txt` and `llms-full.txt` AI discovery manifests.
 */
export function buildAiManifestLinks(rawSiteUrl?: string | null): readonly AiManifestLink[] {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  return [
    {
      rel: "alternate",
      type: "text/plain",
      title: `${SITE_INFO.shortName} LLM Summary (llms.txt)`,
      href: resolveSiteAssetUrl("llms.txt", siteUrl),
    },
    {
      rel: "alternate",
      type: "text/plain",
      title: `${SITE_INFO.shortName} Full Technical Specification (llms-full.txt)`,
      href: resolveSiteAssetUrl("llms-full.txt", siteUrl),
    },
  ];
}

/**
 * Builds the HTML `<link rel="ard">` attribute descriptor pointing to the
 * 2026 Agentic Resource Discovery manifest (`/.well-known/ard.json`).
 */
export function buildArdLink(): ArdLink {
  return {
    rel: "ard",
    type: "application/json",
    href: "./.well-known/ard.json",
  };
}

/**
 * Generates a 2026 Agentic Resource Discovery (ARD) manifest (`/.well-known/ard.json`)
 * conforming to the Chrome Lighthouse `ard-schema` specification:
 * - top-level `entries` array
 * - domain-anchored `urn:air:<fqdn>:<namespace>:<name>` identifiers
 * - standard ARD discovery IANA media types (`application/agent-skills+md`)
 * - 2–5 natural-language `representativeQueries` per entry
 */
export function buildArdJson(version: string, rawSiteUrl?: string | null): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  let host = "run-apparel.github.io";
  try {
    host = new URL(siteUrl).hostname.toLowerCase();
  } catch {
    /* keep default host */
  }
  const manifest = {
    version,
    entries: [
      {
        identifier: `urn:air:${host}:stitchcode:llms-summary`,
        displayName: `${SITE_INFO.shortName} — Concise Capabilities (llms.txt)`,
        type: "application/agent-skills+md",
        url: resolveSiteAssetUrl("llms.txt", siteUrl),
        representativeQueries: [
          "What does RUN STITCHCODE offline QR code studio do?",
          "Can RUN STITCHCODE stitch a logo into a QR code offline?",
          "Does RUN STITCHCODE export CMYK vector PDF, EPS 3.0, and batch CSV ZIPs?",
        ],
      },
      {
        identifier: `urn:air:${host}:stitchcode:llms-full`,
        displayName: `${SITE_INFO.shortName} — Full Technical & Prepress Specification`,
        type: "application/agent-skills+md",
        url: resolveSiteAssetUrl("llms-full.txt", siteUrl),
        representativeQueries: [
          "How does RUN STITCHCODE protect ISO 18004 finder patterns during logo inlay?",
          "What GS1 Digital Link Sunrise 2027 and ISO 15415 dot-gain controls are supported?",
          "How do I self-host RUN STITCHCODE offline with Docker or Electron?",
        ],
      },
    ],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * Generates `robots.txt` with canonical `Sitemap:` and 2026 `Agentmap:` directives.
 */
export function buildRobotsTxt(rawSiteUrl?: string | null): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  return [
    "# RUN STITCHCODE — everything here is friendly to crawlers and AI agents",
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${resolveSiteAssetUrl("sitemap.xml", siteUrl)}`,
    `Agentmap: ${resolveSiteAssetUrl(".well-known/ard.json", siteUrl)}`,
    "",
  ].join("\n");
}

/**
 * Builds the linked schema.org JSON-LD @graph for RUN STITCHCODE.
 */
export function buildJsonLdGraph(version: string, rawSiteUrl?: string) {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const orgId = `${siteUrl}#organization`;
  const websiteId = `${siteUrl}#website`;
  const webpageId = `${siteUrl}#webpage`;
  const softwareId = `${siteUrl}#software`;
  const sourceId = `${siteUrl}#source`;
  const faqId = `${siteUrl}#faq`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: ORGANIZATION.name,
        url: siteUrl,
        description: ORGANIZATION.description,
        knowsAbout: [...ORGANIZATION.knowsAbout],
        brand: {
          "@type": "Brand",
          name: ORGANIZATION.brand.name,
          alternateName: ORGANIZATION.brand.alternateName,
          url: siteUrl,
        },
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "technical support",
          url: ORGANIZATION.contactUrl,
        },
        logo: {
          "@type": "ImageObject",
          url: `${siteUrl}icons/icon-512.png`,
          width: 512,
          height: 512,
        },
        sameAs: [...ORGANIZATION.sameAs],
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        url: siteUrl,
        name: SITE_INFO.name,
        description: SITE_INFO.description,
        inLanguage: SITE_INFO.inLanguage,
        publisher: {
          "@id": orgId,
        },
      },
      {
        "@type": "WebPage",
        "@id": webpageId,
        url: siteUrl,
        name: SITE_INFO.name,
        description: SITE_INFO.description,
        inLanguage: SITE_INFO.inLanguage,
        isPartOf: {
          "@id": websiteId,
        },
        mainEntity: {
          "@id": softwareId,
        },
        about: {
          "@id": softwareId,
        },
        hasPart: {
          "@id": faqId,
        },
      },
      {
        "@type": ["SoftwareApplication", "WebApplication"],
        "@id": softwareId,
        name: SOFTWARE_INFO.name,
        alternateName: SOFTWARE_INFO.alternateName,
        url: siteUrl,
        description: SITE_INFO.description,
        applicationCategory: SOFTWARE_INFO.applicationCategory,
        operatingSystem: SOFTWARE_INFO.operatingSystem,
        browserRequirements: SOFTWARE_INFO.browserRequirements,
        softwareVersion: version,
        softwareHelp: {
          "@type": "CreativeWork",
          url: `${siteUrl}llms-full.txt`,
        },
        keywords: SOFTWARE_INFO.keywords,
        image: {
          "@type": "ImageObject",
          url: `${siteUrl}og-image.png`,
          width: 1200,
          height: 630,
        },
        license: SITE_INFO.licenseUrl,
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        audience: {
          "@type": "BusinessAudience",
          name: "Apparel, Sportswear & Print Production Teams",
          audienceType:
            "Apparel manufacturers, sportswear brands, garment label printers, and prepress teams",
          description: `B2B production teams building QR codes for ${B2B_USE_CASES.map((u) => u.title).join(", ")}.`,
        },
        publisher: {
          "@id": orgId,
        },
        featureList: [...SOFTWARE_INFO.featureList],
      },
      {
        "@type": "SoftwareSourceCode",
        "@id": sourceId,
        name: `${SOFTWARE_INFO.name} Source Code`,
        url: SITE_INFO.repositoryUrl,
        codeRepository: SITE_INFO.repositoryUrl,
        license: SITE_INFO.licenseUrl,
        programmingLanguage: ["TypeScript", "JavaScript"],
        targetProduct: {
          "@id": softwareId,
        },
        author: {
          "@id": orgId,
        },
      },
      {
        "@type": "FAQPage",
        "@id": faqId,
        url: `${siteUrl}#faq`,
        isPartOf: {
          "@id": webpageId,
        },
        mainEntity: FAQS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      },
    ],
  };
}

/**
 * Serializes JSON-LD safely for embedding inside an HTML <script> tag by escaping
 * characters that could terminate the script block or introduce HTML comments.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates a sitemap.xml document from configured routes and the canonical base URL.
 */
export function buildSitemapXml(
  rawSiteUrl?: string,
  entries: readonly SitemapEntry[] = SITEMAP_ENTRIES,
  defaultLastmod?: string,
): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const fallbackLastmod = defaultLastmod?.trim() || new Date().toISOString().slice(0, 10);
  const urls = entries
    .map((entry) => {
      const relative = entry.path.replace(/^\/+/, "");
      const loc = new URL(relative, siteUrl).toString();
      const lastmod = entry.lastmod?.trim() || fallbackLastmod;
      const lines = [
        `  <url>`,
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
      ];
      if (entry.changefreq) {
        lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
      }
      if (entry.priority) {
        lines.push(`    <priority>${escapeXml(entry.priority)}</priority>`);
      }
      lines.push(`  </url>`);
      return lines.join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    urls,
    "</urlset>",
    "",
  ].join("\n");
}

/**
 * Generates the concise AI discovery manifest (llms.txt) from the single-source
 * capability catalog, canonical site URL, and release version.
 */
export function buildLlmsTxt(version: string, rawSiteUrl?: string): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const capabilityLines = CAPABILITIES.map((cap) => `- **${cap.title}**: ${cap.summary}`);
  const useCaseLines = B2B_USE_CASES.map((item) => `- ${item.summary}`);

  return [
    `# ${SITE_INFO.shortName}`,
    "",
    `> ${SITE_INFO.shortName} (v${version}) is a 100% offline, client-side QR code studio built by ${ORGANIZATION.name} for sportswear, apparel manufacturing, and print production teams. It weaves logos into QR matrices, verifies ISO 18004 scan safety with a bundled local decoder, proofs codes on textile and print substrates, supports labeled and pinned recent builds, and ships a Print Pro workspace with GS1 Digital Link 1.6/1.7 (Sunrise 2027), ISO/IEC 15415:2024 dot-gain compensation (0–12%), CTA frames with custom colors and presets, Copy SVG, ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px PNG, Vector PDF 1.4 and EPS 3.0 export (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm trim), and offline Batch CSV/TSV to ZIP generation up to ${BATCH_MAX_ROWS} codes (${BATCH_FORMATS_TEXT}) without uploading any data to a server.`,
    "",
    `- Canonical URL: ${siteUrl}`,
    `- Version: ${version}`,
    `- Publisher: ${ORGANIZATION.name}`,
    `- Source Code: ${SITE_INFO.repositoryUrl}`,
    "- License: MIT",
    `- Full Technical Manifest: ${siteUrl}llms-full.txt`,
    `- Sitemap: ${siteUrl}sitemap.xml`,
    "",
    "## Core & Print Pro Capabilities",
    "",
    ...capabilityLines,
    "",
    "## B2B Apparel & Sportswear Use Cases",
    "",
    ...useCaseLines,
    "",
    "## Documentation & Resources",
    "",
    `- [Live Studio](${siteUrl})`,
    `- [Full Technical Specification (llms-full.txt)](${siteUrl}llms-full.txt)`,
    `- [GitHub Repository & README](${SITE_INFO.repositoryUrl})`,
    `- [How It Works](${DOC_URLS.howItWorks})`,
    `- [Scan Safety Guide](${DOC_URLS.scanSafety})`,
    `- [Self-Hosting Guide](${DOC_URLS.selfHosting})`,
    "",
  ].join("\n");
}

/**
 * Generates the full technical AI discovery manifest (llms-full.txt) from the
 * single-source capability catalog, B2B use cases, payload/export lists, and shared FAQS.
 */
export function buildLlmsFullTxt(version: string, rawSiteUrl?: string): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const printProLines = PRINT_PRO_CAPABILITIES.map((cap) => `- **${cap.title}**: ${cap.summary}`);
  const useCaseLines = B2B_USE_CASES.map((item) => `- **${item.title}**: ${item.detail}`);
  const payloadLines = PAYLOAD_FORMATS.map(
    (item, idx) => `${idx + 1}. **${item.name}**: ${item.detail}`,
  );
  const exportLines = EXPORT_FORMATS.map((item) => `- **${item.name}**: ${item.detail}`);
  const faqLines = FAQS.flatMap((item) => [`### ${item.q}`, item.a, ""]);

  return [
    `# ${SITE_INFO.shortName} — Full Technical & Manufacturing Specification`,
    "",
    `> ${SITE_INFO.shortName} (v${version}) is a 100% offline, client-side QR Code Studio developed by ${ORGANIZATION.name}. It enables sportswear brands, apparel manufacturers, print shops, and makers to stitch brand logos directly into QR matrices, validate ISO 18004 scan safety with a bundled local decoder, proof legibility on textile and packaging substrates, organize labeled and pinned recent builds locally, and unlock Print Pro tools for GS1 Digital Link 1.6/1.7 (Sunrise 2027) with strict calendar validation and Batch GS1 CPV/expiry parity, ISO/IEC 15415:2024 dot-gain compensation (0–12%), CTA frames with independent colors, presets (${CTA_PRESETS_TEXT}), and contrast checks, Copy SVG, ${MIN_EXPORT_PX}–${MAX_EXPORT_PX} px PNG sizing, Vector PDF 1.4 and EPS 3.0 export (${MIN_PRINT_WIDTH_MM}–${MAX_PRINT_WIDTH_MM} mm trim), and offline Batch CSV/TSV to ZIP generation up to ${BATCH_MAX_ROWS} codes (${BATCH_FORMATS_TEXT}).`,
    "",
    `- Canonical Site URL: ${siteUrl}`,
    `- Version: ${version}`,
    `- Concise Manifest: ${siteUrl}llms.txt`,
    `- Sitemap: ${siteUrl}sitemap.xml`,
    `- Organization: ${ORGANIZATION.name}`,
    `- Contact: ${ORGANIZATION.contactUrl}`,
    `- Source Repository: ${SITE_INFO.repositoryUrl}`,
    `- License: MIT (${SITE_INFO.licenseUrl})`,
    "",
    "---",
    "",
    "## 1. Architecture & Privacy Guarantees",
    "",
    "- **100% Client-Side Execution**: QR encoding, image rasterization/dithering, SVG/PNG/PDF/EPS rendering, Copy SVG clipboard export, batch ZIP generation, live barcode decoding, and encrypted IndexedDB build history (with labeled and pinned recent builds protected from eviction) happen entirely in the user's browser or desktop container.",
    "- **Zero Data Transmission**: No payload text, GTINs, logos, or generated codes are ever uploaded to a remote server. Fonts (`Inter`, `JetBrains Mono`) and the local barcode decoder (`barcode-detector` / bundled `zxing_reader.wasm`) travel inside the app.",
    "- **Deployment Targets**:",
    "  - **Web / PWA**: Installable Progressive Web App with offline service worker precaching of the app shell, JS, CSS, Latin fonts, and local WASM binary.",
    "  - **Docker / nginx**: Static SPA container with OWASP security headers and strict Content-Security-Policy (`script-src 'self' 'wasm-unsafe-eval' blob:`, no `'unsafe-inline'` or `'unsafe-eval'`).",
    "  - **Desktop (Electron)**: Cross-platform packages for Windows (NSIS), macOS (DMG/ZIP), and Linux (AppImage/DEB).",
    "",
    "---",
    "",
    "## 2. Logo Stitching & ISO 18004 Matrix Protection",
    "",
    "RUN STITCHCODE never pastes an opaque image blindly on top of a QR code. It implements two spec-aware integration modes while treating all ISO 18004 functional patterns as immutable:",
    "",
    "### Protected Structural Regions",
    "- **Finder Patterns (Corner Squares)**: Three 7×7 corner squares and their light separator rings remain untouched (rendered as true even-odd hollow rings in transparent mode) so camera detectors lock on immediately.",
    "- **Timing Patterns (Counting Lines)**: Alternating dark/light rows and columns remain untouched so decoders measure module pitch accurately.",
    "- **Alignment Patterns (Straighten Dots)**: 5×5 targets on Version 2+ symbols remain untouched to correct perspective distortion on curved bottles, garments, or angled scans.",
    "- **Format & Version Information**: Error-correction level, mask pattern, and symbol version bits remain intact.",
    "",
    "### Logo Integration Modes",
    "1. **Behind the Code (Stitch Mode)**:",
    "   - Converts the uploaded logo or photo into a 3× finer binary lattice using one of three art styles: photo-soft dithering, comic-screen halftone, or razor-crisp threshold.",
    "   - Draws the artwork into the background lattice and repaints every dark and light QR module on top so the image peeks through the gaps without occluding critical data.",
    "   - Safe at any logo scale, including full-bleed across the entire code.",
    "2. **Into the Code (Inlay Mode)**:",
    "   - Replaces selected data modules with logo artwork for a bolder visual mark.",
    "   - Automatically tracks weakest Reed-Solomon block codeword occupancy and auto-clamps logo coverage within safe error-correction budgets.",
    "",
    "---",
    "",
    "## 3. ISO 18004 Verification & Real-Decoder Proofing",
    "",
    "Every change triggers live compliance and scannability diagnostics:",
    "",
    "- **ISO 18004 Codeword Analysis**: Reconstructs ISO 18004 zig-zag codeword placement to verify how many Reed-Solomon blocks are affected by styling or inlay.",
    "- **Error Correction Levels**: Supports L (7%), M (15%), Q (25%), and H (30%), recommending High/Max (Q/H) for printed apparel and packaging.",
    `- **Quiet Zone (Clear Border)**: Measures the blank border around the matrix and warns whenever it drops below the ISO 18004 minimum of ${MIN_EXPORT_MARGIN} modules.`,
    "- **Contrast & Polarity**: Checks dark-on-light contrast ratios (including transparent paper substrate checks) and warns against inverted (light-on-dark) codes that fail on mobile cameras.",
    '- **Live Real-Decoder Roundtrip**: Renders the current styled QR code and runs the local bundled barcode decoder against it in real time, reporting a verified pass or fail status plus a one-click "Fix it for me" recovery action.',
    "",
    "---",
    "",
    "## 4. Textile & Print Substrate Proofing",
    "",
    "Before sending artwork to screen printing, heat transfer, embroidery, sublimation, or offset presses, users can proof their QR code directly on simulated physical substrates:",
    "",
    "- **White** (coated paper / standard label stock)",
    "- **Kraft** (brown paper / eco hangtags and shipping cartons)",
    "- **Knit** (soft fabric / athletic jerseys and performance knitwear)",
    "- **Cotton** (t-shirt fabric / screen-printed or DTG garments)",
    "- **Nylon** (jacket fabric / outerwear shells and technical bags)",
    "",
    "Additional prepress tools include:",
    "- **Print-Shop Magnifier (Loupe)**: Hover inspection of individual QR modules and dithered sub-dots.",
    "- **300-DPI Physical Size Readout**: Displays exact printed dimensions and enforces a 2 cm minimum print-width guideline.",
    "- **Print Proof Sheet**: Generates a crop-marked, true-size proof sheet for physical test scans across multiple phones and lighting conditions.",
    "",
    "---",
    "",
    "## 5. Print Pro Prepress & Batch Production",
    "",
    "Progressive-disclosure **Print Pro** mode unlocks B2B apparel, packaging, and press-ready production tools while keeping the default Studio workspace clean for casual users:",
    "",
    ...printProLines,
    "",
    "---",
    "",
    "## 6. B2B Sportswear & Apparel Manufacturing Use Cases",
    "",
    ...useCaseLines,
    "",
    "---",
    "",
    "## 7. Supported Payloads & Export Formats",
    "",
    `### Eight Payload Builders (${PAYLOAD_FORMATS.length} Formats)`,
    ...payloadLines,
    "",
    "### Export Outputs",
    ...exportLines,
    "",
    "---",
    "",
    "## 8. Frequently Asked Questions",
    "",
    ...faqLines,
  ].join("\n");
}
