import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { FAQ } from "../components/Sections";
import {
  DEFAULT_SITE_URL,
  FAQS,
  ORGANIZATION,
  buildJsonLdGraph,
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
  "@type": string;
  "@id"?: string;
  [key: string]: unknown;
}

interface JsonLdGraph {
  "@context": string;
  "@graph": JsonLdNode[];
}

function assertValidJsonLdGraph(graph: JsonLdGraph, expectedVersion: string, expectedSiteUrl: string) {
  expect(graph["@context"]).toBe("https://schema.org");
  expect(Array.isArray(graph["@graph"])).toBe(true);

  const byType = new Map<string, JsonLdNode>();
  for (const node of graph["@graph"]) {
    byType.set(node["@type"], node);
  }

  expect([...byType.keys()].sort()).toEqual([
    "FAQPage",
    "Organization",
    "SoftwareApplication",
    "WebSite",
  ]);

  const org = byType.get("Organization")!;
  expect(org.name).toBe(ORGANIZATION.name);
  expect(org["@id"]).toBe(`${expectedSiteUrl}#organization`);

  const website = byType.get("WebSite")!;
  expect(website.url).toBe(expectedSiteUrl);
  expect(website.publisher).toEqual({ "@id": `${expectedSiteUrl}#organization` });

  const software = byType.get("SoftwareApplication")!;
  expect(software.softwareVersion).toBe(expectedVersion);
  expect(software.url).toBe(expectedSiteUrl);
  expect(software.publisher).toEqual({ "@id": `${expectedSiteUrl}#organization` });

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
  it("generates a valid linked schema.org @graph synced with package.json and FAQS", () => {
    const graph = buildJsonLdGraph(PACKAGE_JSON.version, DEFAULT_SITE_URL) as unknown as JsonLdGraph;
    assertValidJsonLdGraph(graph, PACKAGE_JSON.version, DEFAULT_SITE_URL);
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

  it("emits valid sitemap.xml markup with canonical absolute URLs", () => {
    const xml = buildSitemapXml("https://example.com/app", [
      { path: "/", changefreq: "weekly", priority: "1.0" },
      { path: "/guide", changefreq: "monthly", priority: "0.8" },
    ]);

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://example.com/app/</loc>");
    expect(xml).toContain("<loc>https://example.com/app/guide</loc>");
    expect(xml).toContain("</urlset>");
  });

  it("keeps robots.txt, llms.txt, and llms-full.txt consistent with canonical URLs", () => {
    const robots = readFileSync(path.join(ROOT, "public/robots.txt"), "utf8");
    const llms = readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    const llmsFull = readFileSync(path.join(ROOT, "public/llms-full.txt"), "utf8");

    expect(robots).toMatch(/^User-agent:\s*\*/m);
    expect(robots).toMatch(/^Allow:\s*\//m);
    expect(robots).toContain(`Sitemap: ${DEFAULT_SITE_URL}sitemap.xml`);

    expect(llms).toContain("# RUN STITCHCODE");
    expect(llms).toContain(DEFAULT_SITE_URL);
    expect(llms).toContain("ISO 18004");
    expect(llms).toContain("llms-full.txt");

    expect(llmsFull).toContain("# RUN STITCHCODE");
    expect(llmsFull).toContain(DEFAULT_SITE_URL);
    expect(llmsFull).toContain("ISO 18004");
    for (const item of FAQS) {
      expect(llmsFull).toContain(item.q);
    }
  });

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

  it("validates built dist/ SEO artifacts when present", () => {
    const distIndex = path.join(ROOT, "dist/index.html");
    if (!existsSync(distIndex)) {
      return;
    }

    const html = readFileSync(distIndex, "utf8");
    const matches = [
      ...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi),
    ];
    expect(matches).toHaveLength(1);

    const parsed = JSON.parse(matches[0][1]) as JsonLdGraph;
    assertValidJsonLdGraph(parsed, PACKAGE_JSON.version, DEFAULT_SITE_URL);

    const distSitemap = readFileSync(path.join(ROOT, "dist/sitemap.xml"), "utf8");
    expect(distSitemap).toContain(`<loc>${DEFAULT_SITE_URL}</loc>`);
    expect(distSitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');

    const distRobots = readFileSync(path.join(ROOT, "dist/robots.txt"), "utf8");
    expect(distRobots).toContain(`Sitemap: ${DEFAULT_SITE_URL}sitemap.xml`);

    expect(existsSync(path.join(ROOT, "dist/llms.txt"))).toBe(true);
    expect(existsSync(path.join(ROOT, "dist/llms-full.txt"))).toBe(true);
  });
});
