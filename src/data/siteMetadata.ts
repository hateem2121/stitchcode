interface FaqItem {
  readonly q: string;
  readonly a: string;
}

interface SitemapEntry {
  readonly path: string;
  readonly changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  readonly priority?: string;
}

export const DEFAULT_SITE_URL = "https://run-apparel.github.io/stitchcode/";

export const ORGANIZATION = {
  name: "RUN-APPAREL",
  url: "https://github.com/RUN-APPAREL/stitchcode",
  email: "support@stitchcode.com",
  logoUrl: "https://raw.githubusercontent.com/RUN-APPAREL/stitchcode/main/docs/assets/og-image.png",
  sameAs: ["https://github.com/RUN-APPAREL/stitchcode"],
} as const;

const SITE_INFO = {
  name: "RUN STITCHCODE — QR Code Studio",
  shortName: "RUN STITCHCODE",
  alternateName: "Stitchcode QR Code Studio",
  description:
    "RUN STITCHCODE — a 100% offline QR code studio. Stitch a logo into the matrix, proof it on real print materials, and export crisp PNG or vector SVG.",
  inLanguage: "en",
  repositoryUrl: "https://github.com/RUN-APPAREL/stitchcode",
  licenseUrl: "https://github.com/RUN-APPAREL/stitchcode/blob/main/LICENSE",
  imageUrl: "https://raw.githubusercontent.com/RUN-APPAREL/stitchcode/main/docs/assets/og-image.png",
} as const;

const SOFTWARE_INFO = {
  name: "RUN STITCHCODE",
  alternateName: "Stitchcode QR Code Studio",
  applicationCategory: "DesignApplication",
  operatingSystem: "Web, Windows, macOS, Linux",
  featureList: [
    "100% offline client-side QR code generation with zero server uploads",
    "Logo stitching and inlay with protected ISO 18004 functional patterns",
    "Live real-decoder verification and scan-safety diagnostics",
    "Textile and print substrate proofing on paper, kraft, knit, cotton, and nylon",
    "True vector SVG, high-resolution 2048px PNG, and crop-marked print proof sheet exports",
    "Seven payload formats: URL, text, Wi-Fi, vCard, email, SMS, and phone",
  ],
} as const;

export const FAQS: readonly FaqItem[] = [
  {
    q: "Are my codes generated on a server?",
    a: "No. Everything happens right in your browser — building, styling and saving. Nothing you type is ever sent anywhere, which is also why the whole tool keeps working with no internet.",
  },
  {
    q: "How big can I print my code?",
    a: "As large as you like. The SVG export is true vector, so a billboard is as sharp as a business card. For PNG, pick 2048px for large-format work and check the 300-DPI size readout under the proof.",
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
 * trailing slash. Empty, whitespace-only, slash-only, malformed, or non-HTTP(S)
 * values fall back safely to {@link DEFAULT_SITE_URL}.
 */
export function normalizeSiteUrl(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  if (!trimmed) {
    return DEFAULT_SITE_URL;
  }

  try {
    const parsed = new URL(`${trimmed}/`);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname
    ) {
      return DEFAULT_SITE_URL;
    }
    return `${trimmed}/`;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/**
 * Builds the linked schema.org JSON-LD @graph for RUN STITCHCODE.
 */
export function buildJsonLdGraph(version: string, rawSiteUrl?: string) {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const orgId = `${siteUrl}#organization`;
  const websiteId = `${siteUrl}#website`;
  const softwareId = `${siteUrl}#software`;
  const faqId = `${siteUrl}#faq`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: ORGANIZATION.name,
        url: ORGANIZATION.url,
        email: ORGANIZATION.email,
        logo: {
          "@type": "ImageObject",
          url: ORGANIZATION.logoUrl,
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
        "@type": "SoftwareApplication",
        "@id": softwareId,
        name: SOFTWARE_INFO.name,
        alternateName: SOFTWARE_INFO.alternateName,
        url: siteUrl,
        description: SITE_INFO.description,
        applicationCategory: SOFTWARE_INFO.applicationCategory,
        operatingSystem: SOFTWARE_INFO.operatingSystem,
        softwareVersion: version,
        image: SITE_INFO.imageUrl,
        license: SITE_INFO.licenseUrl,
        codeRepository: SITE_INFO.repositoryUrl,
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        publisher: {
          "@id": orgId,
        },
        featureList: [...SOFTWARE_INFO.featureList],
      },
      {
        "@type": "FAQPage",
        "@id": faqId,
        url: `${siteUrl}#faq`,
        isPartOf: {
          "@id": websiteId,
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
): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const urls = entries
    .map((entry) => {
      const relative = entry.path.replace(/^\/+/, "");
      const loc = new URL(relative, siteUrl).toString();
      const lines = [`  <url>`, `    <loc>${escapeXml(loc)}</loc>`];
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
 * Generates robots.txt pointing crawlers to the canonical sitemap.xml URL.
 */
export function buildRobotsTxt(rawSiteUrl?: string): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  return [
    `# ${SITE_INFO.shortName} — everything here is friendly to crawlers`,
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${siteUrl}sitemap.xml`,
    "",
  ].join("\n");
}

/**
 * Generates the concise llms.txt discovery manifest using the canonical origin
 * and shared site metadata definitions.
 */
export function buildLlmsTxt(rawSiteUrl?: string): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  return [
    `# ${SITE_INFO.shortName}`,
    "",
    `> ${SOFTWARE_INFO.name} is a 100% offline, client-side QR code studio built by ${ORGANIZATION.name} for sportswear, apparel manufacturing, and print production teams. It weaves logos into QR matrices, verifies ISO 18004 scan safety with a real decoder, proofs codes on textile and print substrates, and exports true vector SVG and high-DPI PNG files without uploading any data to a server.`,
    "",
    `- Canonical URL: ${siteUrl}`,
    `- Publisher: ${ORGANIZATION.name}`,
    `- Source Code: ${SITE_INFO.repositoryUrl}`,
    "- License: MIT",
    `- Full Technical Manifest: ${siteUrl}llms-full.txt`,
    `- Sitemap: ${siteUrl}sitemap.xml`,
    "",
    "## Core Capabilities",
    "",
    '- **Logo Stitching & Inlay**: Embed brand marks either behind the QR lattice ("Behind the code" 3x fine dithered/halftone pattern) or inlaid into data modules ("Into the code") while strictly protecting ISO 18004 functional patterns (finder squares, timing lines, alignment targets, format/version bits).',
    "- **ISO 18004 Verification & Live Decode**: Evaluates Reed-Solomon error correction capacity (L/M/Q/H), codeword damage budget, quiet-zone width (>= 4 modules), foreground/background polarity and contrast, and decodes the rendered code live using a real barcode decoder before export.",
    "- **Textile & Print Substrate Proofing**: Preview QR codes directly on White paper, Kraft (brown paper), Knit (soft fabric), Cotton (t-shirt fabric), and Nylon (jacket fabric), with a print-shop loupe magnifier, 300-DPI physical size readout, and crop-marked print proof sheet enforcing a 2 cm minimum print size.",
    `- **100% Offline & Privacy-First Architecture**: Zero server requests, zero accounts, zero telemetry. Runs in the browser as an installable PWA, self-hosted via Docker/nginx with strict CSP (\`script-src 'self' blob:\`), or packaged as a cross-platform Electron desktop app (${SOFTWARE_INFO.operatingSystem}).`,
    "- **Production Exports & Payload Types**: Export true vector SVG, up to 2048px PNG, or print proof sheets for 7 payload types: URL/Link, Text, Wi-Fi, vCard/Contact, Email, SMS, and Phone.",
    "",
    "## B2B Apparel & Sportswear Use Cases",
    "",
    "- Garment hangtags, woven or heat-transfer care labels, and neck-label branding with embedded team or brand marks.",
    "- Digital Product Passports (DPP), batch traceability, and factory-floor carton/polybag labeling without internet dependency.",
    "- Sportswear authentication, fan engagement, and event teamwear QR proofs tested on knit, cotton, and nylon substrates before press runs.",
    "",
    "## Documentation & Resources",
    "",
    `- [Live Studio](${siteUrl})`,
    `- [Full Technical Specification (llms-full.txt)](${siteUrl}llms-full.txt)`,
    `- [GitHub Repository & README](${SITE_INFO.repositoryUrl})`,
    `- [How It Works](${SITE_INFO.repositoryUrl}/blob/main/docs/HOW_IT_WORKS.md)`,
    `- [Scan Safety Guide](${SITE_INFO.repositoryUrl}/blob/main/docs/SCAN_SAFETY.md)`,
    `- [Self-Hosting Guide](${SITE_INFO.repositoryUrl}/blob/main/docs/SELF_HOSTING.md)`,
    "",
  ].join("\n");
}

/**
 * Generates the comprehensive llms-full.txt technical specification using the
 * canonical origin and shared metadata/FAQ definitions.
 */
export function buildLlmsFullTxt(rawSiteUrl?: string): string {
  const siteUrl = normalizeSiteUrl(rawSiteUrl);
  const faqLines = FAQS.flatMap((item, index) => [
    `### ${item.q}`,
    item.a,
    ...(index < FAQS.length - 1 ? [""] : []),
  ]);

  return [
    `# ${SITE_INFO.shortName} — Full Technical & Manufacturing Specification`,
    "",
    `> ${SOFTWARE_INFO.name} is a 100% offline, client-side QR Code Studio developed by ${ORGANIZATION.name}. It enables sportswear brands, apparel manufacturers, print shops, and makers to stitch brand logos directly into QR matrices, validate ISO 18004 scan safety with a real decoder, proof legibility on textile and packaging substrates, and export production-ready vector SVG, high-resolution PNG, and crop-marked print proof sheets.`,
    "",
    `- Canonical Site URL: ${siteUrl}`,
    `- Concise Manifest: ${siteUrl}llms.txt`,
    `- Sitemap: ${siteUrl}sitemap.xml`,
    `- Organization: ${ORGANIZATION.name}`,
    `- Contact: ${ORGANIZATION.email}`,
    `- Source Repository: ${SITE_INFO.repositoryUrl}`,
    `- License: MIT (${SITE_INFO.licenseUrl})`,
    "",
    "---",
    "",
    "## 1. Architecture & Privacy Guarantees",
    "",
    "- **100% Client-Side Execution**: QR encoding, image rasterization/dithering, SVG/PNG rendering, live barcode decoding, and build history storage happen entirely in the user's browser or desktop container.",
    "- **Zero Data Transmission**: No payload text, logos, or generated codes are ever uploaded to a remote server. Fonts (`Inter`, `JetBrains Mono`) and the barcode decoder (`barcode-detector` / `zxing-wasm`) are bundled locally.",
    "- **Deployment Targets**:",
    "  - **Web / PWA**: Installable Progressive Web App with offline service worker caching.",
    "  - **Docker / nginx**: Static SPA container with OWASP security headers and strict Content-Security-Policy (`script-src 'self' blob:`, no `'unsafe-inline'` scripts).",
    `  - **Desktop (Electron)**: Cross-platform packages for ${SOFTWARE_INFO.operatingSystem} (NSIS, DMG/ZIP, AppImage/DEB).`,
    "",
    "---",
    "",
    "## 2. Logo Stitching & ISO 18004 Matrix Protection",
    "",
    `${SOFTWARE_INFO.name} never pastes an opaque image blindly on top of a QR code. It implements two spec-aware integration modes while treating all ISO 18004 functional patterns as immutable:`,
    "",
    "### Protected Structural Regions",
    "- **Finder Patterns (Corner Squares)**: Three 7×7 corner squares and their light separator rings remain untouched so camera detectors lock on immediately.",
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
    "   - Automatically tracks Reed-Solomon codeword occupancy so logo coverage stays within safe error-correction budgets (recommended under ~25% of the symbol).",
    "",
    "---",
    "",
    "## 3. ISO 18004 Verification & Real-Decoder Proofing",
    "",
    "Every change triggers live compliance and scannability diagnostics:",
    "",
    "- **ISO 18004 Codeword Analysis**: Reconstructs ISO 18004 zig-zag codeword placement to verify how many Reed-Solomon blocks are affected by styling or inlay.",
    "- **Error Correction Levels**: Supports L (7%), M (15%), Q (25%), and H (30%), recommending High/Max (Q/H) for printed apparel and packaging.",
    "- **Quiet Zone (Clear Border)**: Measures the blank border around the matrix and warns whenever it drops below the ISO 18004 minimum of 4 modules.",
    "- **Contrast & Polarity**: Checks dark-on-light contrast ratios and warns against inverted (light-on-dark) codes that fail on mobile cameras.",
    '- **Live Real-Decoder Roundtrip**: Renders the current styled QR code and runs an actual barcode decoder against it in real time, reporting a verified pass or fail status plus a one-click "Fix it for me" recovery action.',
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
    "## 5. B2B Sportswear & Apparel Manufacturing Use Cases",
    "",
    "- **Garment Hangtags & Packaging**: Generate branded, scannable hangtag QR codes on white or kraft stock linking to product pages, sizing guides, or sustainability stories.",
    "- **Woven, Printed & Heat-Transfer Care Labels**: Proof high-error-correction QR codes on cotton, knit, and nylon substrates to ensure wash-resistant scannability.",
    "- **Digital Product Passports (DPP) & Traceability**: Create serialized or batch-level QR artwork offline on factory-floor workstations without exposing proprietary SKUs or URLs to third-party SaaS generators.",
    "- **Teamwear & Merchandise Authentication**: Stitch club crests or sportswear brand marks directly into high-contrast QR matrices while preserving instant smartphone decode reliability.",
    "",
    "---",
    "",
    "## 6. Supported Payloads & Export Formats",
    "",
    "### Seven Payload Builders",
    "1. **Link (URL)**",
    "2. **Text (Plain message)**",
    "3. **Wi-Fi (SSID, security, password)**",
    "4. **Contact Card (vCard)**",
    "5. **Email (mailto with subject and body)**",
    "6. **SMS / Message**",
    "7. **Phone Number (tel)**",
    "",
    "### Export Outputs",
    "- **Vector SVG**: Resolution-independent vector output suitable from tiny garment labels to large-format banners and billboards.",
    "- **High-Resolution PNG**: Crisp raster exports up to 2048×2048 px with 300-DPI size guidance.",
    "- **Print Proof Sheet**: Crop-marked proof sheet for physical scanner sign-off.",
    "",
    "---",
    "",
    "## 7. Frequently Asked Questions",
    "",
    ...faqLines,
    "",
  ].join("\n");
}
