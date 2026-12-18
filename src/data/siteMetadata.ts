export interface FaqItem {
  readonly q: string;
  readonly a: string;
}

export interface SitemapEntry {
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

export const SITE_INFO = {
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

export const SOFTWARE_INFO = {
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
    q: "Are our garment SKUs and QR payloads processed on a server?",
    a: "No. Encoding, logo stitching, textile proofing, and real-time decoding all run locally in your browser. Pre-release OEM and private label product links, factory batch IDs, and EU Digital Product Passport URLs never leave your device, and the studio works 100% offline.",
  },
  {
    q: "What print sizes and formats work for hangtags and care labels?",
    a: "Export true vector SVG for factory prepress on garment hangtags, heat-transfer sheets, and woven care labels — it stays sharp at any press resolution. For raster workflows, export 2048px PNG and check the 300-DPI physical size readout under the proof, keeping final label codes at least 2 cm wide.",
  },
  {
    q: "How does logo stitching stay scannable on sportswear labels and hangtags?",
    a: "Two ISO 18004-safe modes keep finder patterns and timing lines untouched. 'Behind the code' halftones your brand mark into the lattice gaps so every module stays intact across hangtag production runs. 'Into the code' inlays the mark into data modules (keep coverage under 25% with High or Max error correction). Every change is scanned back with a real decoder before you send files to a garment manufacturer.",
  },
  {
    q: "Why does textile printing require a dark code on a light background?",
    a: "Phone cameras and warehouse scanners are calibrated for dark modules on a light background. Inverted light-on-dark heat transfers on black sportswear or dark nylon outerwear fail frequently in retail lighting, so the scan report warns you and recommends a light label patch or high-contrast backing.",
  },
  {
    q: "Why does the studio enforce a 4-module quiet zone on apparel labels?",
    a: "ISO 18004 requires at least four empty modules on every side so scanners can separate the matrix from care symbols, sewing seams, trims, and die-cut hangtag edges. Stitchcode measures your quiet zone live and enforces the 4-module floor on every SVG and PNG export.",
  },
];

export const SITEMAP_ENTRIES: readonly SitemapEntry[] = [
  {
    path: "/",
    changefreq: "weekly",
    priority: "1.0",
  },
];

/**
 * Ensures the canonical site URL is an absolute HTTP(S) URL with a single trailing slash.
 */
export function normalizeSiteUrl(rawUrl?: string): string {
  const candidate = rawUrl?.trim() || DEFAULT_SITE_URL;
  const parsed = new URL(candidate);
  const normalizedPath = parsed.pathname.endsWith("/") ? parsed.pathname : `${parsed.pathname}/`;
  return `${parsed.origin}${normalizedPath}`;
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
