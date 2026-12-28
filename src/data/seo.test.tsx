import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import App from "../App";
import { FAQ } from "../components/Sections";
import { CTA_PRESETS as STYLE_PANEL_CTA_PRESETS } from "../components/StylePanel";
import {
  BATCH_FORMATS as BATCH_REEXPORT_FORMATS,
  BATCH_MAX_ROWS as BATCH_REEXPORT_MAX_ROWS,
} from "../lib/batch";
import {
  BATCH_FORMATS,
  BATCH_MAX_ROWS,
  CTA_PRESETS,
  MAX_EXPORT_PX,
  MAX_PRINT_WIDTH_MM,
  MIN_EXPORT_MARGIN,
  MIN_EXPORT_PX,
  MIN_PRINT_WIDTH_MM,
} from "../lib/capabilities";
import { __resetVaultForTests } from "../lib/crypto";
import {
  MAX_EXPORT_PX as STYLE_MAX_EXPORT_PX,
  MAX_PRINT_WIDTH_MM as STYLE_MAX_PRINT_WIDTH_MM,
  MIN_EXPORT_MARGIN as STYLE_MIN_EXPORT_MARGIN,
  MIN_EXPORT_PX as STYLE_MIN_EXPORT_PX,
  MIN_PRINT_WIDTH_MM as STYLE_MIN_PRINT_WIDTH_MM,
} from "../lib/style";
import { SITE_URL } from "../lib/site";
import {
  B2B_USE_CASES,
  DEFAULT_SITE_URL,
  DOC_URLS,
  EXPORT_FORMATS,
  FAQS,
  FOOTER_DOC_LINKS,
  FOOTER_ENTITY_LINKS,
  ORGANIZATION,
  PAYLOAD_FORMATS,
  PRIMARY_NAV_LINKS,
  PRINT_PRO_CAPABILITIES,
  buildAiManifestLinks,
  buildArdJson,
  buildArdLink,
  buildFooterLinks,
  buildJsonLdGraph,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  isElectronAppProtocol,
  normalizeSiteUrl,
  resolveSiteAssetUrl,
  serializeJsonLd,
} from "./siteMetadata";

const ROOT = path.resolve(__dirname, "../..");
const PACKAGE_JSON = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
  version: string;
  build?: { files?: string[] };
};

interface JsonLdNode {
  "@type": string | string[];
  "@id"?: string;
  [key: string]: unknown;
}

interface JsonLdGraph {
  "@context": string;
  "@graph": JsonLdNode[];
}

function getTypeKey(type: string | string[]): string {
  return Array.isArray(type) ? type.join(",") : type;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface DecodedPng {
  width: number;
  height: number;
  channels: number;
  pixels: Uint8Array;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buffer: Buffer): DecodedPng {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buffer.subarray(0, 8).equals(signature)).toBe(true);

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Buffer[] = [];

  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const data = buffer.subarray(dataStart, dataEnd);
    offset = dataEnd + 4; // skip 4-byte CRC

    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
  }

  expect(bitDepth).toBe(8);
  expect(interlace).toBe(0);
  expect([2, 6]).toContain(colorType);

  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const pixels = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;

    for (let i = 0; i < stride; i++) {
      const value = raw[srcRow + i];
      const left = i >= channels ? pixels[dstRow + i - channels] : 0;
      const up = y > 0 ? pixels[dstRow - stride + i] : 0;
      const upLeft = y > 0 && i >= channels ? pixels[dstRow - stride + i - channels] : 0;

      let recon: number;
      if (filter === 0) {
        recon = value;
      } else if (filter === 1) {
        recon = (value + left) & 0xff;
      } else if (filter === 2) {
        recon = (value + up) & 0xff;
      } else if (filter === 3) {
        recon = (value + ((left + up) >> 1)) & 0xff;
      } else if (filter === 4) {
        recon = (value + paethPredictor(left, up, upLeft)) & 0xff;
      } else {
        throw new Error(`Unsupported PNG filter type: ${filter}`);
      }
      pixels[dstRow + i] = recon;
    }
  }

  return { width, height, channels, pixels };
}

function isOgBackgroundPixel(png: DecodedPng, x: number, y: number): boolean {
  const idx = (y * png.width + x) * png.channels;
  return png.pixels[idx] === 0x1c && png.pixels[idx + 1] === 0x1c && png.pixels[idx + 2] === 0x1a;
}

function assertPrintProFeatureCoverage(
  text: string,
  opts: { includeCtaPresets?: boolean; includeRecentBuilds?: boolean } = {},
) {
  expect(text).toMatch(/GS1 Digital Link/i);
  expect(text).toMatch(/Sunrise 2027/i);
  expect(text).toMatch(/calendar/i);
  expect(text).toMatch(/CPV/i);
  expect(text).toMatch(/expiry/i);
  expect(text).toMatch(/ISO\/IEC 15415:2024/i);
  expect(text).toMatch(/dot-gain/i);
  expect(text).toMatch(/CTA frames/i);
  expect(text).toMatch(/presets/i);
  expect(text).toMatch(/contrast/i);
  expect(text).toMatch(/Copy SVG/i);
  expect(text).toMatch(/Vector PDF 1\.4/i);
  expect(text).toMatch(/EPS 3\.0/i);
  expect(text).toMatch(/Batch EPS/i);
  expect(text).toMatch(/bleed/i);
  expect(text).toMatch(/crop marks/i);
  expect(text).toMatch(/Batch CSV\/TSV/i);
  expect(text).toMatch(new RegExp(`\\b${MIN_EXPORT_MARGIN}\\b`));
  expect(text).toMatch(new RegExp(`\\b${MIN_EXPORT_PX}\\b`));
  expect(text).toMatch(new RegExp(`\\b${MAX_EXPORT_PX}\\b`));
  expect(text).toMatch(new RegExp(`${MIN_PRINT_WIDTH_MM}[–-]${MAX_PRINT_WIDTH_MM}\\s*mm`, "i"));
  expect(text).toMatch(new RegExp(`\\b${BATCH_MAX_ROWS}\\b`));
  for (const format of BATCH_FORMATS) {
    expect(text).toMatch(new RegExp(escapeRegex(format), "i"));
  }
  if (opts.includeCtaPresets) {
    for (const preset of CTA_PRESETS) {
      expect(text).toContain(preset);
    }
  }
  if (opts.includeRecentBuilds) {
    expect(text).toMatch(/labeled/i);
    expect(text).toMatch(/pinned/i);
  }
  expect(text).not.toMatch(/2048\s*(?:×\s*2048\s*)?px/i);
}

function collectIdReferences(value: unknown, refs: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectIdReferences(item, refs);
    }
    return refs;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 1 && keys[0] === "@id" && typeof record["@id"] === "string") {
      refs.push(record["@id"]);
      return refs;
    }
    for (const nested of Object.values(record)) {
      collectIdReferences(nested, refs);
    }
  }
  return refs;
}

function assertValidJsonLdGraph(graph: JsonLdGraph, expectedVersion: string, expectedSiteUrl: string) {
  expect(graph["@context"]).toBe("https://schema.org");
  expect(Array.isArray(graph["@graph"])).toBe(true);
  expect(graph["@graph"]).toHaveLength(6);

  const byType = new Map<string, JsonLdNode>();
  const definedIds = new Set<string>();
  for (const node of graph["@graph"]) {
    const typeKey = getTypeKey(node["@type"]);
    byType.set(typeKey, node);
    if (typeof node["@id"] === "string") {
      definedIds.add(node["@id"]);
    }

    // Schema.org domain rule: codeRepository is valid exclusively on SoftwareSourceCode
    if (typeKey === "SoftwareSourceCode") {
      expect(node.codeRepository).toBe("https://github.com/RUN-APPAREL/stitchcode");
    } else {
      expect(node.codeRepository).toBeUndefined();
    }
  }

  expect([...byType.keys()].sort()).toEqual([
    "FAQPage",
    "Organization",
    "SoftwareApplication,WebApplication",
    "SoftwareSourceCode",
    "WebPage",
    "WebSite",
  ]);

  // Every @id reference in the graph must resolve to a defined node @id
  const allRefs = collectIdReferences(graph["@graph"]);
  expect(allRefs.length).toBeGreaterThan(0);
  for (const ref of allRefs) {
    expect(definedIds.has(ref)).toBe(true);
  }

  const org = byType.get("Organization")!;
  expect(org.name).toBe(ORGANIZATION.name);
  expect(org["@id"]).toBe(`${expectedSiteUrl}#organization`);
  expect(org.url).toBe(expectedSiteUrl);
  expect(org.email).toBeUndefined();
  expect(typeof org.description).toBe("string");
  expect((org.description as string).length).toBeGreaterThan(0);
  expect(Array.isArray(org.knowsAbout)).toBe(true);
  const knowsAboutText = (org.knowsAbout as string[]).join(" | ");
  expect(knowsAboutText).toMatch(/QR code prepress/i);
  expect(knowsAboutText).toMatch(/ISO 18004/i);
  expect(knowsAboutText).toMatch(/GS1 Digital Link/i);
  expect(knowsAboutText).toMatch(/apparel labeling/i);
  expect(org.brand).toEqual({
    "@type": "Brand",
    name: ORGANIZATION.brand.name,
    alternateName: ORGANIZATION.brand.alternateName,
    url: expectedSiteUrl,
  });
  expect(org.contactPoint).toEqual({
    "@type": "ContactPoint",
    contactType: "technical support",
    url: ORGANIZATION.contactUrl,
  });
  expect(org.logo).toEqual({
    "@type": "ImageObject",
    url: `${expectedSiteUrl}icons/icon-512.png`,
    width: 512,
    height: 512,
  });
  expect(org.sameAs).toEqual(["https://github.com/RUN-APPAREL"]);
  expect(org.sameAs as string[]).not.toContain(expectedSiteUrl);
  expect(org.sameAs as string[]).not.toContain("https://github.com/RUN-APPAREL/stitchcode");

  const website = byType.get("WebSite")!;
  expect(website["@id"]).toBe(`${expectedSiteUrl}#website`);
  expect(website.url).toBe(expectedSiteUrl);
  expect(website.publisher).toEqual({ "@id": `${expectedSiteUrl}#organization` });

  const webpage = byType.get("WebPage")!;
  expect(webpage["@id"]).toBe(`${expectedSiteUrl}#webpage`);
  expect(webpage.url).toBe(expectedSiteUrl);
  expect(webpage.isPartOf).toEqual({ "@id": `${expectedSiteUrl}#website` });
  expect(webpage.mainEntity).toEqual({ "@id": `${expectedSiteUrl}#software` });
  expect(webpage.about).toEqual({ "@id": `${expectedSiteUrl}#software` });
  expect(webpage.hasPart).toEqual({ "@id": `${expectedSiteUrl}#faq` });

  const software = byType.get("SoftwareApplication,WebApplication")!;
  expect(software["@type"]).toEqual(["SoftwareApplication", "WebApplication"]);
  expect(software["@id"]).toBe(`${expectedSiteUrl}#software`);
  expect(software.softwareVersion).toBe(expectedVersion);
  expect(software.url).toBe(expectedSiteUrl);
  expect(software.codeRepository).toBeUndefined();
  expect(software.publisher).toEqual({ "@id": `${expectedSiteUrl}#organization` });
  expect(software.image).toEqual({
    "@type": "ImageObject",
    url: `${expectedSiteUrl}og-image.png`,
    width: 1200,
    height: 630,
  });
  expect(typeof software.browserRequirements).toBe("string");
  expect((software.browserRequirements as string).length).toBeGreaterThan(0);
  expect(software.softwareHelp).toEqual({
    "@type": "CreativeWork",
    url: `${expectedSiteUrl}llms-full.txt`,
  });
  expect(typeof software.keywords).toBe("string");
  expect((software.keywords as string).length).toBeGreaterThan(0);
  const audience = software.audience as {
    "@type": string;
    name: string;
    audienceType: string;
    description: string;
  };
  expect(audience["@type"]).toBe("BusinessAudience");
  expect(audience.name.length).toBeGreaterThan(0);
  expect(audience.audienceType.length).toBeGreaterThan(0);
  for (const useCase of B2B_USE_CASES) {
    expect(audience.description).toContain(useCase.title);
  }

  const source = byType.get("SoftwareSourceCode")!;
  expect(source["@id"]).toBe(`${expectedSiteUrl}#source`);
  expect(source.codeRepository).toBe("https://github.com/RUN-APPAREL/stitchcode");
  expect(source.license).toBe("https://github.com/RUN-APPAREL/stitchcode/blob/main/LICENSE");
  expect(source.programmingLanguage).toEqual(["TypeScript", "JavaScript"]);
  expect(source.targetProduct).toEqual({ "@id": `${expectedSiteUrl}#software` });
  expect(source.author).toEqual({ "@id": `${expectedSiteUrl}#organization` });

  const serialized = JSON.stringify(graph);
  expect(serialized).not.toContain("raw.githubusercontent.com");
  expect(serialized).not.toContain("stitchcode.com");
  expect(serialized).not.toMatch(/2048\s*(?:×\s*2048\s*)?px/i);

  const featureList = software.featureList as string[];
  expect(Array.isArray(featureList)).toBe(true);
  const featureText = featureList.join("\n");
  expect(featureText).toMatch(/Eight payload formats/i);
  assertPrintProFeatureCoverage(featureText, {
    includeCtaPresets: true,
    includeRecentBuilds: true,
  });
  expect(software.keywords as string).toMatch(/EPS 3\.0/i);
  expect(software.keywords as string).toMatch(/Batch EPS/i);
  expect(software.keywords as string).toMatch(/Copy SVG/i);
  expect(software.keywords as string).toContain(`${MAX_EXPORT_PX}px`);

  const faqPage = byType.get("FAQPage")!;
  expect(faqPage["@id"]).toBe(`${expectedSiteUrl}#faq`);
  expect(faqPage.isPartOf).toEqual({ "@id": `${expectedSiteUrl}#webpage` });
  const mainEntity = faqPage.mainEntity as Array<{
    "@type": string;
    name: string;
    acceptedAnswer: { "@type": string; text: string };
  }>;
  expect(mainEntity).toHaveLength(FAQS.length);
  mainEntity.forEach((entity, idx) => {
    expect(entity["@type"]).toBe("Question");
    expect(entity.name).toBe(FAQS[idx].q);
    expect(entity.acceptedAnswer["@type"]).toBe("Answer");
    expect(entity.acceptedAnswer.text).toBe(FAQS[idx].a);
  });
}

describe("SEO structured data, sitemap, and AI manifests", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.localStorage.clear();
    __resetVaultForTests();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  it("shares prepress capability constants across runtime modules and siteMetadata without stale 2048 px limits", () => {
    expect(STYLE_MIN_EXPORT_MARGIN).toBe(MIN_EXPORT_MARGIN);
    expect(STYLE_MIN_EXPORT_PX).toBe(MIN_EXPORT_PX);
    expect(STYLE_MAX_EXPORT_PX).toBe(MAX_EXPORT_PX);
    expect(STYLE_MIN_PRINT_WIDTH_MM).toBe(MIN_PRINT_WIDTH_MM);
    expect(STYLE_MAX_PRINT_WIDTH_MM).toBe(MAX_PRINT_WIDTH_MM);
    expect(BATCH_REEXPORT_MAX_ROWS).toBe(BATCH_MAX_ROWS);
    expect(BATCH_REEXPORT_FORMATS).toBe(BATCH_FORMATS);
    expect(STYLE_PANEL_CTA_PRESETS).toBe(CTA_PRESETS);

    const pngFormat = EXPORT_FORMATS.find((f) => f.id === "png");
    const epsFormat = EXPORT_FORMATS.find((f) => f.id === "eps");
    const batchFormat = EXPORT_FORMATS.find((f) => f.id === "batch");
    expect(pngFormat?.detail).toContain(String(MIN_EXPORT_PX));
    expect(pngFormat?.detail).toContain(String(MAX_EXPORT_PX));
    expect(epsFormat?.name).toMatch(/EPS 3\.0/i);
    expect(epsFormat?.detail).toMatch(
      new RegExp(`${MIN_PRINT_WIDTH_MM}[–-]${MAX_PRINT_WIDTH_MM}\\s*mm`, "i"),
    );
    expect(epsFormat?.detail).toMatch(/3 mm bleed/i);
    expect(epsFormat?.detail).toMatch(/8 registration crop marks/i);
    expect(batchFormat?.detail).toContain(String(BATCH_MAX_ROWS));
    for (const fmt of BATCH_FORMATS) {
      expect(batchFormat?.detail).toMatch(new RegExp(escapeRegex(fmt), "i"));
    }

    const siteMetadataSource = readFileSync(path.join(ROOT, "src/data/siteMetadata.ts"), "utf8");
    expect(siteMetadataSource).not.toMatch(/2048/);
  });

  it("generates a valid linked schema.org @graph synced with package.json, Print Pro capabilities, and FAQS", () => {
    expect(PAYLOAD_FORMATS).toHaveLength(8);
    expect(PRINT_PRO_CAPABILITIES.length).toBeGreaterThanOrEqual(5);
    const graph = buildJsonLdGraph(PACKAGE_JSON.version, DEFAULT_SITE_URL) as unknown as JsonLdGraph;
    assertValidJsonLdGraph(graph, PACKAGE_JSON.version, DEFAULT_SITE_URL);

    // Custom siteUrl without trailing slash resolves same-origin assets cleanly without double slashes
    const customGraph = buildJsonLdGraph(
      PACKAGE_JSON.version,
      "https://example.com/stitchcode",
    ) as unknown as JsonLdGraph;
    assertValidJsonLdGraph(customGraph, PACKAGE_JSON.version, "https://example.com/stitchcode/");
  });

  it("normalizes canonical URLs with a single trailing slash", () => {
    expect(normalizeSiteUrl("https://example.com/stitchcode")).toBe(
      "https://example.com/stitchcode/",
    );
    expect(normalizeSiteUrl("https://example.com/stitchcode/")).toBe(
      "https://example.com/stitchcode/",
    );
    expect(normalizeSiteUrl("https://example.com/stitchcode///")).toBe(
      "https://example.com/stitchcode/",
    );
    expect(normalizeSiteUrl("  https://example.com/stitchcode  ")).toBe(
      "https://example.com/stitchcode/",
    );
    expect(normalizeSiteUrl("")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("   \t\n  ")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("///")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(null)).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl(undefined)).toBe(DEFAULT_SITE_URL);
  });

  it("resolves site asset URLs and builds alternate AI manifest links cleanly", () => {
    expect(resolveSiteAssetUrl("llms.txt")).toBe(`${DEFAULT_SITE_URL}llms.txt`);
    expect(resolveSiteAssetUrl("/llms-full.txt", DEFAULT_SITE_URL)).toBe(
      `${DEFAULT_SITE_URL}llms-full.txt`,
    );
    expect(resolveSiteAssetUrl("llms.txt", "https://example.com/custom-app")).toBe(
      "https://example.com/custom-app/llms.txt",
    );
    expect(resolveSiteAssetUrl("///llms-full.txt", "https://example.com/custom-app///")).toBe(
      "https://example.com/custom-app/llms-full.txt",
    );
    expect(resolveSiteAssetUrl("  llms.txt  ", null)).toBe(`${DEFAULT_SITE_URL}llms.txt`);

    const defaultLinks = buildAiManifestLinks();
    expect(defaultLinks).toHaveLength(2);
    expect(defaultLinks.map((l) => ({ rel: l.rel, type: l.type, href: l.href }))).toEqual([
      {
        rel: "alternate",
        type: "text/plain",
        href: `${DEFAULT_SITE_URL}llms.txt`,
      },
      {
        rel: "alternate",
        type: "text/plain",
        href: `${DEFAULT_SITE_URL}llms-full.txt`,
      },
    ]);
    for (const link of defaultLinks) {
      expect(link.title.length).toBeGreaterThan(0);
    }

    const customLinks = buildAiManifestLinks("https://example.com/custom-app");
    expect(customLinks.map((l) => ({ rel: l.rel, type: l.type, href: l.href }))).toEqual([
      {
        rel: "alternate",
        type: "text/plain",
        href: "https://example.com/custom-app/llms.txt",
      },
      {
        rel: "alternate",
        type: "text/plain",
        href: "https://example.com/custom-app/llms-full.txt",
      },
    ]);
  });

  it("escapes closing script sequences when serializing JSON-LD", () => {
    const payload = { text: "</script><script>alert(1)</script> & <!-- comment -->" };
    const serialized = serializeJsonLd(payload);
    expect(serialized).not.toContain("</script>");
    expect(serialized).not.toContain("<");
    expect(serialized).not.toContain(">");
    expect(JSON.parse(serialized)).toEqual(payload);
  });

  it("renders all shared FAQ questions in the FAQ component", () => {
    render(<FAQ />);
    for (const item of FAQS) {
      expect(screen.getByText(item.q)).toBeInTheDocument();
    }
    // First FAQ item is expanded by default and matches verbatim
    expect(screen.getByText(FAQS[0].a)).toBeInTheDocument();
  });

  it("emits valid sitemap.xml markup with canonical absolute URLs and lastmod timestamps", () => {
    const xml = buildSitemapXml(
      "https://example.com/app",
      [
        { path: "/", lastmod: "2026-06-15", changefreq: "weekly", priority: "1.0" },
        { path: "/guide", changefreq: "monthly", priority: "0.8" },
      ],
      "2026-06-01",
    );

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://example.com/app/</loc>");
    expect(xml).toContain("<lastmod>2026-06-15</lastmod>");
    expect(xml).toContain("<loc>https://example.com/app/guide</loc>");
    expect(xml).toContain("<lastmod>2026-06-01</lastmod>");
    expect(xml).toContain("</urlset>");

    // Omitting lastmod and defaultLastmod falls back to current UTC YYYY-MM-DD
    const fallbackXml = buildSitemapXml("https://example.com/app", [{ path: "/" }]);
    expect(fallbackXml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(fallbackXml).not.toContain("<lastmod></lastmod>");
  });

  it("generates llms.txt and llms-full.txt from single-source metadata without static public/ duplicates", () => {
    expect(existsSync(path.join(ROOT, "public/llms.txt"))).toBe(false);
    expect(existsSync(path.join(ROOT, "public/llms-full.txt"))).toBe(false);

    const robots = readFileSync(path.join(ROOT, "public/robots.txt"), "utf8");
    const llms = buildLlmsTxt(PACKAGE_JSON.version, DEFAULT_SITE_URL);
    const llmsFull = buildLlmsFullTxt(PACKAGE_JSON.version, DEFAULT_SITE_URL);

    expect(robots).toMatch(/^User-agent:\s*\*/m);
    expect(robots).toMatch(/^Allow:\s*\//m);
    expect(robots).toContain(`Sitemap: ${DEFAULT_SITE_URL}sitemap.xml`);
    expect(robots).toContain(`Agentmap: ${DEFAULT_SITE_URL}.well-known/ard.json`);

    // 2026 Agentic Resource Discovery (ARD) manifest & robots.txt builder
    expect(existsSync(path.join(ROOT, "public/.nojekyll"))).toBe(true);
    const ardRaw = buildArdJson(PACKAGE_JSON.version, DEFAULT_SITE_URL);
    const ard = JSON.parse(ardRaw) as {
      version: string;
      entries: Array<{
        identifier: string;
        displayName: string;
        type: string;
        url: string;
        representativeQueries: string[];
      }>;
    };
    expect(ard.version).toBe(PACKAGE_JSON.version);
    expect(ard.entries.length).toBeGreaterThanOrEqual(2);
    for (const entry of ard.entries) {
      expect(entry.identifier).toMatch(/^urn:air:[a-z0-9.-]+\.[a-z0-9.-]+:/);
      expect(entry.displayName.length).toBeGreaterThan(0);
      expect(entry.type).toMatch(/^[a-z0-9-]+\/[a-z0-9.+-]+$/i);
      expect(entry.url).toMatch(/^https:\/\//);
      expect(entry.representativeQueries.length).toBeGreaterThanOrEqual(2);
      expect(entry.representativeQueries.length).toBeLessThanOrEqual(5);
    }
    expect(buildArdLink()).toEqual({
      rel: "ard",
      type: "application/json",
      href: "./.well-known/ard.json",
    });
    expect(buildRobotsTxt("https://example.com/qr")).toContain(
      "Agentmap: https://example.com/qr/.well-known/ard.json",
    );

    expect(llms).toContain("# RUN STITCHCODE");
    expect(llms).toContain(DEFAULT_SITE_URL);
    expect(llms).toContain(`Version: ${PACKAGE_JSON.version}`);
    expect(llms).toContain("ISO 18004");
    expect(llms).toContain("llms-full.txt");
    expect(llms).toMatch(/8 payload types/i);
    assertPrintProFeatureCoverage(llms, {
      includeCtaPresets: true,
      includeRecentBuilds: true,
    });

    expect(llmsFull).toContain("# RUN STITCHCODE");
    expect(llmsFull).toContain(DEFAULT_SITE_URL);
    expect(llmsFull).toContain(`Version: ${PACKAGE_JSON.version}`);
    expect(llmsFull).toContain(ORGANIZATION.contactUrl);
    expect(llmsFull).not.toContain("support@stitchcode.com");
    expect(llmsFull).toContain("ISO 18004");
    expect(llmsFull).toContain("llms.txt");
    expect(llmsFull).toMatch(/Eight Payload Builders/i);
    assertPrintProFeatureCoverage(llmsFull, {
      includeCtaPresets: true,
      includeRecentBuilds: true,
    });
    for (const item of FAQS) {
      expect(llmsFull).toContain(item.q);
      expect(llmsFull).toContain(item.a);
    }
  });

  it("describes PNG, SVG, Vector PDF, EPS, and batch capabilities in manifest.webmanifest", () => {
    const manifestRaw = readFileSync(path.join(ROOT, "public/manifest.webmanifest"), "utf8");
    const manifest = JSON.parse(manifestRaw) as { description: string };

    expect(manifest.description).toMatch(/PNG/i);
    expect(manifest.description).toMatch(/SVG/i);
    expect(manifest.description).toMatch(/Vector PDF/i);
    expect(manifest.description).toMatch(/EPS/i);
    expect(manifest.description).toMatch(/batch/i);
    for (const fmt of BATCH_FORMATS.filter((f) => !f.includes("+"))) {
      expect(manifest.description).toMatch(new RegExp(`\\b${escapeRegex(fmt)}\\b`, "i"));
    }
    expect(manifestRaw).not.toMatch(/2048/);
  });

  it("exposes 8 payload types and a crawlable Print Pro summary in default Studio DOM", async () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    render(<App />);
    await act(async () => {});

    // Default studioMode stays "studio"
    expect(screen.getByRole("radio", { name: "Studio" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Print Pro" })).toHaveAttribute("aria-checked", "false");

    // Hero stat displays 8 ways to share
    const waysLabel = screen.getByText(/ways to share/i);
    expect(waysLabel.parentElement).toHaveTextContent("8");

    // Crawlable Print Pro capability summary is rendered in default Studio mode
    const summary = screen.getByRole("complementary", { name: /Print Pro capabilities/i });
    const summaryText = summary.textContent ?? "";
    expect(summaryText).toMatch(/GS1 Digital Link 1\.6\/1\.7/i);
    expect(summaryText).toMatch(/Sunrise 2027/i);
    expect(summaryText).toMatch(/CPV/i);
    expect(summaryText).toMatch(/expiry/i);
    expect(summaryText).toMatch(/ISO\/IEC 15415:2024/i);
    expect(summaryText).toMatch(/dot-gain/i);
    expect(summaryText).toMatch(/CTA frames/i);
    expect(summaryText).toMatch(/presets/i);
    expect(summaryText).toMatch(/contrast/i);
    expect(summaryText).toMatch(/Vector PDF 1\.4/i);
    expect(summaryText).toMatch(/EPS 3\.0/i);
    expect(summaryText).toMatch(/Copy SVG/i);
    expect(summaryText).toMatch(/bleed/i);
    expect(summaryText).toMatch(/crop marks/i);
    expect(summaryText).toMatch(/CSV\/TSV/i);
    expect(summaryText).toContain(String(MIN_EXPORT_MARGIN));
    expect(summaryText).toContain(String(MIN_EXPORT_PX));
    expect(summaryText).toContain(String(MAX_EXPORT_PX));
    expect(summaryText).toMatch(
      new RegExp(`${MIN_PRINT_WIDTH_MM}[–-]${MAX_PRINT_WIDTH_MM}\\s*mm`, "i"),
    );
    expect(summaryText).toContain(String(BATCH_MAX_ROWS));
    for (const fmt of BATCH_FORMATS) {
      expect(summaryText).toMatch(new RegExp(escapeRegex(fmt), "i"));
    }
    expect(summaryText).not.toMatch(/2048\s*(?:×\s*2048\s*)?px/i);

    // Direct switch button activates Print Pro
    fireEvent.click(within(summary).getByRole("button", { name: /Switch to Print Pro/i }));
    expect(screen.getByRole("radio", { name: "Print Pro" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("tab", { name: /GS1/i })).toBeInTheDocument();
  }, 15_000);

  it("preserves strict script-src CSP without unsafe-inline in index.html and nginx.conf", () => {
    const indexHtml = readFileSync(path.join(ROOT, "index.html"), "utf8");
    const nginxConf = readFileSync(path.join(ROOT, "nginx.conf"), "utf8");

    const htmlCspMatch = indexHtml.match(
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i,
    );
    const nginxCspMatch = nginxConf.match(/add_header\s+Content-Security-Policy\s+"([^"]+)"/);

    expect(htmlCspMatch?.[1]).toContain("script-src 'self' 'wasm-unsafe-eval' blob:");
    expect(htmlCspMatch?.[1]).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(htmlCspMatch?.[1]).not.toMatch(/script-src[^;]*'unsafe-eval'/);
    expect(nginxCspMatch?.[1]).toContain("script-src 'self' 'wasm-unsafe-eval' blob:");
    expect(nginxCspMatch?.[1]).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(nginxCspMatch?.[1]).not.toMatch(/script-src[^;]*'unsafe-eval'/);
  });

  it("excludes web crawler discovery files from Electron packaging", () => {
    const files = PACKAGE_JSON.build?.files ?? [];
    expect(files).toContain("!dist/sitemap.xml");
    expect(files).toContain("!dist/llms.txt");
    expect(files).toContain("!dist/llms-full.txt");
  });

  it("ships an unclipped 1200x630 social preview PNG with complete OpenGraph and Twitter alt text", () => {
    expect(existsSync(path.join(ROOT, "docs/assets/og-image.svg"))).toBe(true);

    const publicPng = readFileSync(path.join(ROOT, "public/og-image.png"));
    const docsPng = readFileSync(path.join(ROOT, "docs/assets/og-image.png"));
    expect(publicPng.equals(docsPng)).toBe(true);

    const decoded = decodePng(publicPng);
    expect(decoded.width).toBe(1200);
    expect(decoded.height).toBe(630);

    // Outer 12 px border must contain zero non-background pixels
    let outerBorderNonBg = 0;
    for (let y = 0; y < decoded.height; y++) {
      for (let x = 0; x < decoded.width; x++) {
        if (x < 12 || x >= decoded.width - 12 || y < 12 || y >= decoded.height - 12) {
          if (!isOgBackgroundPixel(decoded, x, y)) {
            outerBorderNonBg++;
          }
        }
      }
    }
    expect(outerBorderNonBg).toBe(0);

    // Right margin past the dashed frame (x = 1179..1199) must contain zero non-background pixels
    let rightPastFrameNonBg = 0;
    for (let y = 0; y < decoded.height; y++) {
      for (let x = 1179; x < decoded.width; x++) {
        if (!isOgBackgroundPixel(decoded, x, y)) {
          rightPastFrameNonBg++;
        }
      }
    }
    expect(rightPastFrameNonBg).toBe(0);

    // Inner 48 px safe zone to the left of the right dashed frame (x = 1126..1170)
    // must remain clear of text or graphics
    let rightSafeMarginNonBg = 0;
    for (let y = 30; y < decoded.height - 30; y++) {
      for (let x = 1126; x <= 1170; x++) {
        if (!isOgBackgroundPixel(decoded, x, y)) {
          rightSafeMarginNonBg++;
        }
      }
    }
    expect(rightSafeMarginNonBg).toBe(0);

    const indexHtml = readFileSync(path.join(ROOT, "index.html"), "utf8");
    const ogAltMatch = indexHtml.match(/<meta\s+property="og:image:alt"\s+content="([^"]+)"/i);
    const twitterAltMatch = indexHtml.match(/<meta\s+name="twitter:image:alt"\s+content="([^"]+)"/i);
    expect(ogAltMatch?.[1]).toBeTruthy();
    expect(twitterAltMatch?.[1]).toBeTruthy();
    expect(twitterAltMatch?.[1]).toBe(ogAltMatch?.[1]);
    expect(ogAltMatch?.[1]).toMatch(/RUN STITCHCODE/);
    expect(ogAltMatch?.[1]).toMatch(/offline/i);
    expect(ogAltMatch?.[1]).toMatch(/QR Code Studio/i);
  });

  it("validates built dist/ SEO artifacts when present", () => {
    const distIndex = path.join(ROOT, "dist/index.html");
    if (!existsSync(distIndex)) {
      return;
    }

    const html = readFileSync(distIndex, "utf8");
    const parsedDoc = new DOMParser().parseFromString(html, "text/html");
    const manifestLinks = Array.from(
      parsedDoc.head.querySelectorAll('link[rel="alternate"][type="text/plain"]'),
    ).map((el) => ({
      rel: el.getAttribute("rel"),
      type: el.getAttribute("type"),
      title: el.getAttribute("title"),
      href: el.getAttribute("href"),
    }));
    expect(manifestLinks).toEqual(buildAiManifestLinks(DEFAULT_SITE_URL));

    const matches = [
      ...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi),
    ];
    expect(matches).toHaveLength(1);

    const parsed = JSON.parse(matches[0][1]) as JsonLdGraph;
    assertValidJsonLdGraph(parsed, PACKAGE_JSON.version, DEFAULT_SITE_URL);

    const distOgPng = readFileSync(path.join(ROOT, "dist/og-image.png"));
    const publicOgPng = readFileSync(path.join(ROOT, "public/og-image.png"));
    expect(distOgPng.equals(publicOgPng)).toBe(true);
    expect(html).toMatch(/<meta\s+property="og:image:alt"\s+content="[^"]*RUN STITCHCODE[^"]*"/i);
    expect(html).toMatch(/<meta\s+name="twitter:image:alt"\s+content="[^"]*RUN STITCHCODE[^"]*"/i);

    const distSitemap = readFileSync(path.join(ROOT, "dist/sitemap.xml"), "utf8");
    expect(distSitemap).toContain(`<loc>${DEFAULT_SITE_URL}</loc>`);
    expect(distSitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(distSitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');

    const distRobots = readFileSync(path.join(ROOT, "dist/robots.txt"), "utf8");
    expect(distRobots).toContain(`Sitemap: ${DEFAULT_SITE_URL}sitemap.xml`);

    const distLlms = readFileSync(path.join(ROOT, "dist/llms.txt"), "utf8");
    const distLlmsFull = readFileSync(path.join(ROOT, "dist/llms-full.txt"), "utf8");
    expect(distLlms).toBe(buildLlmsTxt(PACKAGE_JSON.version, DEFAULT_SITE_URL));
    expect(distLlmsFull).toBe(buildLlmsFullTxt(PACKAGE_JSON.version, DEFAULT_SITE_URL));
    assertPrintProFeatureCoverage(distLlms, {
      includeCtaPresets: true,
      includeRecentBuilds: true,
    });
    assertPrintProFeatureCoverage(distLlmsFull, {
      includeCtaPresets: true,
      includeRecentBuilds: true,
    });
    expect(html).not.toMatch(/2048\s*(?:×\s*2048\s*)?px/i);
    expect(distLlms).not.toMatch(/2048/);
    expect(distLlmsFull).not.toMatch(/2048/);
  });

  it("shares single-source primary nav, docs URLs, and footer links across metadata and llms.txt", () => {
    expect(PRIMARY_NAV_LINKS.map((link) => link.href)).toEqual([
      "#studio",
      "#checklist",
      "#anatomy",
      "#faq",
    ]);

    expect(isElectronAppProtocol("app:")).toBe(true);
    expect(isElectronAppProtocol("APP:")).toBe(true);
    expect(isElectronAppProtocol("https:")).toBe(false);
    expect(isElectronAppProtocol(undefined)).toBe(false);

    const webLinks = buildFooterLinks("https://example.com/custom-app");
    expect(webLinks.map((l) => l.label)).toEqual([
      "RUN-APPAREL",
      "GitHub",
      "Issues",
      "MIT License",
      "How It Works",
      "Scan Safety",
      "Self-Hosting",
      "llms.txt",
      "llms-full.txt",
    ]);
    expect(webLinks.find((l) => l.label === "RUN-APPAREL")).toEqual({
      label: "RUN-APPAREL",
      href: ORGANIZATION.sameAs[0],
      rel: "me noopener noreferrer",
      group: "entity",
    });
    expect(webLinks.find((l) => l.label === "llms.txt")?.href).toBe(
      "https://example.com/custom-app/llms.txt",
    );
    expect(webLinks.find((l) => l.label === "llms-full.txt")?.href).toBe(
      "https://example.com/custom-app/llms-full.txt",
    );

    const electronLinks = buildFooterLinks(DEFAULT_SITE_URL, { includeAiManifests: false });
    expect(electronLinks).toEqual([...FOOTER_ENTITY_LINKS, ...FOOTER_DOC_LINKS]);
    expect(electronLinks.some((l) => l.label === "llms.txt" || l.label === "llms-full.txt")).toBe(
      false,
    );

    const llms = buildLlmsTxt(PACKAGE_JSON.version, DEFAULT_SITE_URL);
    expect(llms).toContain(DOC_URLS.howItWorks);
    expect(llms).toContain(DOC_URLS.scanSafety);
    expect(llms).toContain(DOC_URLS.selfHosting);
  });

  it("renders entity, docs, and web manifest footer links plus mobile nav anchors in the DOM", async () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    render(<App />);
    await act(async () => {});

    // Desktop and mobile primary navigation share PRIMARY_NAV_LINKS
    const desktopNav = screen.getByRole("navigation", { name: "Primary" });
    const mobileNav = screen.getByRole("navigation", { name: "Primary mobile" });
    expect(mobileNav.className).toContain("lg:hidden");
    for (const { label, href } of PRIMARY_NAV_LINKS) {
      expect(within(desktopNav).getByRole("link", { name: label })).toHaveAttribute("href", href);
      expect(within(mobileNav).getByRole("link", { name: label })).toHaveAttribute("href", href);
    }

    // Footer renders all expected entity, repo, support, license, docs, and manifest links
    const footerNav = screen.getByRole("navigation", { name: "Publisher and documentation" });
    const expectedLinks = buildFooterLinks(SITE_URL, { includeAiManifests: true });
    const renderedLinks = within(footerNav).getAllByRole("link");
    expect(renderedLinks).toHaveLength(expectedLinks.length);

    for (const expected of expectedLinks) {
      const anchor = within(footerNav).getByRole("link", { name: expected.label });
      expect(anchor).toHaveAttribute("href", expected.href);
      expect(anchor).toHaveAttribute("target", "_blank");
      expect(anchor).toHaveAttribute("rel", expected.rel);
    }

    expect(within(footerNav).getByRole("link", { name: "RUN-APPAREL" })).toHaveAttribute(
      "rel",
      "me noopener noreferrer",
    );
  }, 15_000);

  it("omits llms.txt and llms-full.txt footer links when running under Electron app: protocol", async () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: () => true,
    })) as unknown as typeof window.matchMedia;

    const fakeLocation = new URL("app://local/index.html");
    vi.stubGlobal("location", fakeLocation);
    try {
      render(<App />);
      await act(async () => {});

      const footerNav = screen.getByRole("navigation", { name: "Publisher and documentation" });
      const expectedLinks = buildFooterLinks(SITE_URL, { includeAiManifests: false });
      const renderedLinks = within(footerNav).getAllByRole("link");
      expect(renderedLinks).toHaveLength(expectedLinks.length);

      expect(within(footerNav).queryByRole("link", { name: "llms.txt" })).not.toBeInTheDocument();
      expect(
        within(footerNav).queryByRole("link", { name: "llms-full.txt" }),
      ).not.toBeInTheDocument();

      for (const expected of expectedLinks) {
        const anchor = within(footerNav).getByRole("link", { name: expected.label });
        expect(anchor).toHaveAttribute("href", expected.href);
        expect(anchor.getAttribute("href")).toMatch(/^https:\/\//);
        expect(anchor).toHaveAttribute("target", "_blank");
        expect(anchor).toHaveAttribute("rel", expected.rel);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  }, 15_000);
});
