import { readFileSync } from "node:fs";
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import {
  DEFAULT_SITE_URL,
  buildJsonLdGraph,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteUrl,
  serializeJsonLd,
} from "./src/data/siteMetadata.ts";

/**
 * Emits sw.js with its VERSION stamped from package.json at build time —
 * the manual bump in the worker source could (and did) drift behind
 * releases, leaving PWA users on stale caches.
 */
function serviceWorkerVersionPlugin(): Plugin {
  let version = "0.0.0";
  let template = "";
  return {
    name: "stitchcode-sw-version",
    apply: "build",
    buildStart() {
      version = JSON.parse(readFileSync("./package.json", "utf8")).version;
      template = readFileSync("./scripts/sw.template.js", "utf8");
    },
    generateBundle(_options, bundle) {
      const precache = [
        "./",
        "./index.html",
        "./manifest.webmanifest",
        ...Object.keys(bundle)
          .filter(
            (name) =>
              name !== "sw.js" &&
              (/\.(js|css|wasm)$/i.test(name) ||
                /(?:^|\/)(?:inter-latin-wght|jetbrains-mono-latin-\d+)-normal-[^/]+\.woff2$/i.test(
                  name,
                )),
          )
          .map((name) => `./${name}`),
      ];
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace("__SW_VERSION__", `v${version}`)
          .replace("__PRECACHE_ASSETS__", JSON.stringify(precache)),
      });
    },
  };
}

/**
 * Resolves the canonical site URL from process and Vite environment variables
 * in a single precedence order and normalizes it with a single trailing slash:
 *   1. process.env.VITE_SITE_URL
 *   2. config.env.VITE_SITE_URL
 *   3. process.env.SITE_URL
 *   4. config.env.SITE_URL
 *   5. DEFAULT_SITE_URL
 */
export function resolveCanonicalSiteUrl(config: Pick<ResolvedConfig, "env">): string {
  const candidates = [
    process.env.VITE_SITE_URL,
    typeof config.env?.VITE_SITE_URL === "string" ? config.env.VITE_SITE_URL : undefined,
    process.env.SITE_URL,
    typeof config.env?.SITE_URL === "string" ? config.env.SITE_URL : undefined,
  ];
  for (const candidate of candidates) {
    const trimmed = typeof candidate === "string" ? candidate.trim() : "";
    if (trimmed) {
      return normalizeSiteUrl(trimmed);
    }
  }
  return DEFAULT_SITE_URL;
}

/**
 * Injects the single-source schema.org JSON-LD @graph into index.html and
 * emits sitemap.xml, robots.txt, llms.txt, and llms-full.txt using the
 * canonical site URL and package version (while keeping `base: "./"` intact
 * for Electron and portable builds).
 */
function seoMetadataPlugin(): Plugin {
  let version = "0.0.0";
  let siteUrl = DEFAULT_SITE_URL;
  return {
    name: "stitchcode-seo-metadata",
    apply: "build",
    configResolved(config) {
      siteUrl = resolveCanonicalSiteUrl(config);
    },
    buildStart() {
      version = JSON.parse(readFileSync("./package.json", "utf8")).version;
    },
    transformIndexHtml() {
      const jsonLd = serializeJsonLd(buildJsonLdGraph(version, siteUrl));
      return [
        {
          tag: "script",
          attrs: { type: "application/ld+json" },
          children: jsonLd,
          injectTo: "head",
        },
      ];
    },
    generateBundle() {
      const manifests: ReadonlyArray<{ fileName: string; source: string }> = [
        { fileName: "sitemap.xml", source: buildSitemapXml(siteUrl) },
        { fileName: "robots.txt", source: buildRobotsTxt(siteUrl) },
        { fileName: "llms.txt", source: buildLlmsTxt(version, siteUrl) },
        { fileName: "llms-full.txt", source: buildLlmsFullTxt(version, siteUrl) },
      ];
      for (const manifest of manifests) {
        this.emitFile({
          type: "asset",
          fileName: manifest.fileName,
          source: manifest.source,
        });
      }
    },
  };
}

/**
 * The production index.html ships a strict CSP meta tag. In dev, Vite injects
 * an inline HMR/react-refresh preamble that CSP would block — so during
 * `vite` (serve mode only) this plugin swaps the meta tag for a relaxed one.
 */
function devCspPlugin(): Plugin {
  return {
    name: "stitchcode-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html.replace(
        /<meta http-equiv="Content-Security-Policy"[^>]*>/,
        '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\' \'wasm-unsafe-eval\' blob:; style-src \'self\' \'unsafe-inline\'; img-src \'self\' blob: data:; font-src \'self\' data:; connect-src \'self\' ws: http://localhost:* http://127.0.0.1:*; base-uri \'self\'; object-src \'none\';" />',
      );
    },
  };
}

/**
 * Injects the canonical site origin and same-host og-image.png URL into
 * index.html during both serve and build.
 */
function siteMetaPlugin(): Plugin {
  let siteUrl = DEFAULT_SITE_URL;
  return {
    name: "stitchcode-site-meta",
    configResolved(config) {
      siteUrl = resolveCanonicalSiteUrl(config);
    },
    transformIndexHtml(html) {
      const ogImageUrl = `${siteUrl}og-image.png`;
      return html
        .replaceAll("__SITE_URL__", siteUrl)
        .replaceAll("__OG_IMAGE_URL__", ogImageUrl);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    // React Compiler v1 — @vitejs/plugin-react v6 moved default transforms to Oxc
    // and removed its inline `babel` option; @rolldown/plugin-babel runs the compiler.
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    siteMetaPlugin(),
    devCspPlugin(),
    serviceWorkerVersionPlugin(),
    seoMetadataPlugin(),
  ],
  base: "./",
  server: {
    // localhost only — use `vite --host` deliberately if you need LAN access
    port: 3000,
    strictPort: true,
    hmr: {
      port: 3000,
    },
  },
  build: {
    rolldownOptions: {
      input: {
        index: "index.html",
      },
      output: {
        // Whole-path-segment matching (the old substring `includes` also
        // captured unrelated packages). Keep statically imported `dompurify`
        // separate from lazily imported `barcode-detector` / `zxing-wasm` so
        // startup does not preload the decoder fallback.
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "vendor-motion", test: /node_modules[\\/](motion|framer-motion)[\\/]/ },
            { name: "vendor-ui", test: /node_modules[\\/](radix-ui|@radix-ui|lucide-react)[\\/]/ },
            { name: "vendor-dompurify", test: /node_modules[\\/]dompurify[\\/]/ },
            {
              name: "vendor-barcode-detector",
              test: /node_modules[\\/](barcode-detector|zxing-wasm)[\\/]/,
            },
            { name: "vendor-fflate", test: /node_modules[\\/]fflate[\\/]/ },
          ],
        },
      },
    },
    copyPublicDir: true,
    chunkSizeWarningLimit: 600,
  },
});
