import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { resolveCanonicalSiteUrl } from "../../vite.config";
import { FAQ } from "../components/Sections";
import {
  DEFAULT_SITE_URL,
  FAQS,
  ORGANIZATION,
  buildJsonLdGraph,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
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
    expect(normalizeSiteUrl("http://localhost:8080")).toBe("http://localhost:8080/");
    expect(normalizeSiteUrl("javascript:alert(1)")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("ftp://example.com/stitchcode")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("file:///etc/passwd")).toBe(DEFAULT_SITE_URL);
    expect(normalizeSiteUrl("not-a-valid-url")).toBe(DEFAULT_SITE_URL);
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

  it("generates robots.txt, llms.txt, and llms-full.txt consistently for default and custom origins", () => {
    // Static hardcoded copies in public/ must not exist; manifests are generated at build time.
    expect(existsSync(path.join(ROOT, "public/robots.txt"))).toBe(false);
    expect(existsSync(path.join(ROOT, "public/llms.txt"))).toBe(false);
    expect(existsSync(path.join(ROOT, "public/llms-full.txt"))).toBe(false);

    const defaultRobots = buildRobotsTxt();
    const defaultLlms = buildLlmsTxt();
    const defaultLlmsFull = buildLlmsFullTxt();

    expect(defaultRobots).toMatch(/^User-agent:\s*\*/m);
    expect(defaultRobots).toMatch(/^Allow:\s*\//m);
    expect(defaultRobots).toContain(`Sitemap: ${DEFAULT_SITE_URL}sitemap.xml`);

    expect(defaultLlms).toContain("# RUN STITCHCODE");
    expect(defaultLlms).toContain(DEFAULT_SITE_URL);
    expect(defaultLlms).toContain("ISO 18004");
    expect(defaultLlms).toContain(`${DEFAULT_SITE_URL}llms-full.txt`);

    expect(defaultLlmsFull).toContain("# RUN STITCHCODE");
    expect(defaultLlmsFull).toContain(DEFAULT_SITE_URL);
    expect(defaultLlmsFull).toContain("ISO 18004");
    for (const item of FAQS) {
      expect(defaultLlmsFull).toContain(item.q);
      expect(defaultLlmsFull).toContain(item.a);
    }

    const customOrigin = "https://stitchcode.run/";
    const customRobots = buildRobotsTxt("https://stitchcode.run");
    const customLlms = buildLlmsTxt("https://stitchcode.run");
    const customLlmsFull = buildLlmsFullTxt("https://stitchcode.run");

    expect(customRobots).toContain(`Sitemap: ${customOrigin}sitemap.xml`);
    expect(customRobots).not.toContain(DEFAULT_SITE_URL);

    expect(customLlms).toContain(`Canonical URL: ${customOrigin}`);
    expect(customLlms).toContain(`Full Technical Manifest: ${customOrigin}llms-full.txt`);
    expect(customLlms).toContain(`Sitemap: ${customOrigin}sitemap.xml`);
    expect(customLlms).toContain(`[Live Studio](${customOrigin})`);
    expect(customLlms).toContain(
      `[Full Technical Specification (llms-full.txt)](${customOrigin}llms-full.txt)`,
    );
    expect(customLlms).not.toContain(DEFAULT_SITE_URL);

    expect(customLlmsFull).toContain(`Canonical Site URL: ${customOrigin}`);
    expect(customLlmsFull).toContain(`Concise Manifest: ${customOrigin}llms.txt`);
    expect(customLlmsFull).toContain(`Sitemap: ${customOrigin}sitemap.xml`);
    expect(customLlmsFull).not.toContain(DEFAULT_SITE_URL);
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

function assertBuiltArtifactsOrigin(outDir: string, expectedOrigin: string) {
  const html = readFileSync(path.join(outDir, "index.html"), "utf8");
  const sitemap = readFileSync(path.join(outDir, "sitemap.xml"), "utf8");
  const robots = readFileSync(path.join(outDir, "robots.txt"), "utf8");
  const llms = readFileSync(path.join(outDir, "llms.txt"), "utf8");
  const llmsFull = readFileSync(path.join(outDir, "llms-full.txt"), "utf8");

  expect(html).toContain(`<link rel="canonical" href="${expectedOrigin}" />`);
  expect(html).toContain(`<meta property="og:url" content="${expectedOrigin}" />`);
  expect(html).toContain(`<meta property="og:image" content="${expectedOrigin}og-image.png" />`);
  expect(html).toContain(`<meta name="twitter:image" content="${expectedOrigin}og-image.png" />`);

  const jsonLdMatches = [
    ...html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi),
  ];
  expect(jsonLdMatches).toHaveLength(1);
  const parsed = JSON.parse(jsonLdMatches[0][1]) as JsonLdGraph;
  assertValidJsonLdGraph(parsed, PACKAGE_JSON.version, expectedOrigin);

  expect(sitemap).toContain(`<loc>${expectedOrigin}</loc>`);
  expect(robots).toContain(`Sitemap: ${expectedOrigin}sitemap.xml`);
  expect(llms).toContain(`Canonical URL: ${expectedOrigin}`);
  expect(llms).toContain(`Full Technical Manifest: ${expectedOrigin}llms-full.txt`);
  expect(llms).toContain(`Sitemap: ${expectedOrigin}sitemap.xml`);
  expect(llmsFull).toContain(`Canonical Site URL: ${expectedOrigin}`);
  expect(llmsFull).toContain(`Concise Manifest: ${expectedOrigin}llms.txt`);
  expect(llmsFull).toContain(`Sitemap: ${expectedOrigin}sitemap.xml`);

  if (expectedOrigin !== DEFAULT_SITE_URL) {
    for (const content of [html, sitemap, robots, llms, llmsFull]) {
      expect(content).not.toContain(DEFAULT_SITE_URL);
    }
  }
}

function runViteBuildWithEnv(envOverrides: Record<string, string | undefined>): string {
  const outDir = mkdtempSync(path.join(tmpdir(), "stitchcode-seo-build-"));
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.VITE_SITE_URL;
  delete env.SITE_URL;
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  const viteBin = path.join(ROOT, "node_modules/vite/bin/vite.js");
  execFileSync(process.execPath, [viteBin, "build", "--outDir", outDir, "--logLevel", "error"], {
    cwd: ROOT,
    env,
    stdio: "pipe",
  });
  return outDir;
}

describe("Vite build canonical origin parity", () => {
  it("resolves canonical origin in the exact precedence order across process.env and config.env", () => {
    const prevVite = process.env.VITE_SITE_URL;
    const prevSite = process.env.SITE_URL;
    try {
      delete process.env.VITE_SITE_URL;
      delete process.env.SITE_URL;

      // 5. Fallback to DEFAULT_SITE_URL
      expect(resolveCanonicalSiteUrl({ env: {} })).toBe(DEFAULT_SITE_URL);

      // 4. config.env.SITE_URL
      expect(
        resolveCanonicalSiteUrl({ env: { SITE_URL: "https://config-site.stitchcode.run" } }),
      ).toBe("https://config-site.stitchcode.run/");

      // 3. process.env.SITE_URL overrides config.env.SITE_URL
      process.env.SITE_URL = "https://env-site.stitchcode.run";
      expect(
        resolveCanonicalSiteUrl({ env: { SITE_URL: "https://config-site.stitchcode.run" } }),
      ).toBe("https://env-site.stitchcode.run/");

      // 2. config.env.VITE_SITE_URL overrides process.env.SITE_URL
      expect(
        resolveCanonicalSiteUrl({
          env: {
            VITE_SITE_URL: "https://config-vite.stitchcode.run",
            SITE_URL: "https://config-site.stitchcode.run",
          },
        }),
      ).toBe("https://config-vite.stitchcode.run/");

      // 1. process.env.VITE_SITE_URL overrides everything
      process.env.VITE_SITE_URL = "https://env-vite.stitchcode.run";
      expect(
        resolveCanonicalSiteUrl({
          env: {
            VITE_SITE_URL: "https://config-vite.stitchcode.run",
            SITE_URL: "https://config-site.stitchcode.run",
          },
        }),
      ).toBe("https://env-vite.stitchcode.run/");

      // Whitespace-only higher-precedence value falls through to next candidate
      process.env.VITE_SITE_URL = "   ";
      expect(
        resolveCanonicalSiteUrl({
          env: { VITE_SITE_URL: "https://config-vite.stitchcode.run" },
        }),
      ).toBe("https://config-vite.stitchcode.run/");
    } finally {
      if (prevVite === undefined) {
        delete process.env.VITE_SITE_URL;
      } else {
        process.env.VITE_SITE_URL = prevVite;
      }
      if (prevSite === undefined) {
        delete process.env.SITE_URL;
      } else {
        process.env.SITE_URL = prevSite;
      }
    }
  });

  it("falls back to DEFAULT_SITE_URL across all emitted files when no origin env var is set", () => {
    const outDir = runViteBuildWithEnv({});
    try {
      assertBuiltArtifactsOrigin(outDir, DEFAULT_SITE_URL);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("emits identical custom canonical origin across all files when VITE_SITE_URL is set", () => {
    const outDir = runViteBuildWithEnv({ VITE_SITE_URL: "https://stitchcode.run" });
    try {
      assertBuiltArtifactsOrigin(outDir, "https://stitchcode.run/");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("emits identical custom canonical origin across all files when SITE_URL is set", () => {
    const outDir = runViteBuildWithEnv({ SITE_URL: "https://stitchcode.run" });
    try {
      assertBuiltArtifactsOrigin(outDir, "https://stitchcode.run/");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);

  it("gives VITE_SITE_URL precedence over SITE_URL across all emitted files", () => {
    const outDir = runViteBuildWithEnv({
      VITE_SITE_URL: "https://primary.stitchcode.run",
      SITE_URL: "https://fallback.stitchcode.run",
    });
    try {
      assertBuiltArtifactsOrigin(outDir, "https://primary.stitchcode.run/");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 60_000);
});
