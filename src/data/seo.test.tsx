import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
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
import {
  DEFAULT_SITE_URL,
  EXPORT_FORMATS,
  FAQS,
  ORGANIZATION,
  PAYLOAD_FORMATS,
  PRINT_PRO_CAPABILITIES,
  buildJsonLdGraph,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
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

function getHtmlAttr(tag: string, attr: string): string | undefined {
  const match = tag.match(new RegExp(`\\b${attr}=(?:"([^"]*)"|'([^']*)')`, "i"));
  return match?.[1] ?? match?.[2];
}

function assertCrawlableFavicons(html: string, assetRoot: string) {
  const iconLinks = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => ({
      rel: getHtmlAttr(tag, "rel"),
      href: getHtmlAttr(tag, "href"),
      type: getHtmlAttr(tag, "type"),
      sizes: getHtmlAttr(tag, "sizes"),
    }))
    .filter((link) => link.rel?.toLowerCase().split(/\s+/).includes("icon"));

  expect(iconLinks.length).toBeGreaterThanOrEqual(3);

  for (const link of iconLinks) {
    expect(link.href).toBeTruthy();
    expect(link.href).not.toMatch(/^data:/i);
    expect(link.href).toMatch(/^\.\//);

    const filePath = path.join(assetRoot, link.href!.slice(2));
    expect(existsSync(filePath), `Expected favicon asset to exist: ${filePath}`).toBe(true);
    expect(statSync(filePath).size).toBeGreaterThan(0);
  }

  expect(iconLinks).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ href: "./favicon.ico", sizes: "any" }),
      expect.objectContaining({ href: "./icons/icon.svg", type: "image/svg+xml" }),
      expect.objectContaining({
        href: "./icons/icon-192.png",
        type: "image/png",
        sizes: "192x192",
      }),
    ]),
  );

  const icoBuffer = readFileSync(path.join(assetRoot, "favicon.ico"));
  expect(icoBuffer.readUInt16LE(0)).toBe(0);
  expect(icoBuffer.readUInt16LE(2)).toBe(1);
  const frameCount = icoBuffer.readUInt16LE(4);
  expect(frameCount).toBeGreaterThanOrEqual(2);
  const frameSizes = new Set<string>();
  for (let i = 0; i < frameCount; i += 1) {
    const entryOffset = 6 + i * 16;
    const width = icoBuffer[entryOffset] === 0 ? 256 : icoBuffer[entryOffset];
    const height = icoBuffer[entryOffset + 1] === 0 ? 256 : icoBuffer[entryOffset + 1];
    frameSizes.add(`${width}x${height}`);
  }
  expect(frameSizes.has("48x48")).toBe(true);
  expect(frameSizes.has("32x32")).toBe(true);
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

function assertValidJsonLdGraph(graph: JsonLdGraph, expectedVersion: string, expectedSiteUrl: string) {
  expect(graph["@context"]).toBe("https://schema.org");
  expect(Array.isArray(graph["@graph"])).toBe(true);

  const byType = new Map<string, JsonLdNode>();
  for (const node of graph["@graph"]) {
    byType.set(getTypeKey(node["@type"]), node);
  }

  expect([...byType.keys()].sort()).toEqual([
    "FAQPage",
    "Organization",
    "SoftwareApplication,WebApplication",
    "WebSite",
  ]);

  const org = byType.get("Organization")!;
  expect(org.name).toBe(ORGANIZATION.name);
  expect(org["@id"]).toBe(`${expectedSiteUrl}#organization`);
  expect(org.url).toBe(expectedSiteUrl);
  expect(org.email).toBeUndefined();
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
  expect(org.sameAs).toEqual([expectedSiteUrl, "https://github.com/RUN-APPAREL/stitchcode"]);

  const website = byType.get("WebSite")!;
  expect(website.url).toBe(expectedSiteUrl);
  expect(website.publisher).toEqual({ "@id": `${expectedSiteUrl}#organization` });

  const software = byType.get("SoftwareApplication,WebApplication")!;
  expect(software["@type"]).toEqual(["SoftwareApplication", "WebApplication"]);
  expect(software["@id"]).toBe(`${expectedSiteUrl}#software`);
  expect(software.softwareVersion).toBe(expectedVersion);
  expect(software.url).toBe(expectedSiteUrl);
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
  expect(faqPage.isPartOf).toEqual({ "@id": `${expectedSiteUrl}#website` });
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
      addListener: vi.fn(),
      removeListener: vi.fn(),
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
    const waysLabel = screen.getByText("ways to share");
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

  it("declares crawlable SVG, PNG, and ICO favicons in index.html without data URIs", () => {
    const indexHtml = readFileSync(path.join(ROOT, "index.html"), "utf8");
    assertCrawlableFavicons(indexHtml, path.join(ROOT, "public"));
  });

  it("excludes web crawler discovery files from Electron packaging", () => {
    const files = PACKAGE_JSON.build?.files ?? [];
    expect(files).toContain("!dist/sitemap.xml");
    expect(files).toContain("!dist/llms.txt");
    expect(files).toContain("!dist/llms-full.txt");
  });

  it("validates built dist/ SEO artifacts when present", () => {
    const distIndex = path.join(ROOT, "dist/index.html");
    if (!existsSync(distIndex)) {
      return;
    }

    const html = readFileSync(distIndex, "utf8");
    assertCrawlableFavicons(html, path.join(ROOT, "dist"));
    const matches = [
      ...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi),
    ];
    expect(matches).toHaveLength(1);

    const parsed = JSON.parse(matches[0][1]) as JsonLdGraph;
    assertValidJsonLdGraph(parsed, PACKAGE_JSON.version, DEFAULT_SITE_URL);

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
});
