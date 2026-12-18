import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import {
  buildRouteManifest,
  buildSitemapXml,
  loadB2BData,
  render404Page,
  renderB2BLandingPage,
} from "./scripts/renderLandingPages.mjs";
import {
  DEFAULT_SITE_URL,
  buildJsonLdGraph,
  serializeJsonLd,
} from "./src/data/siteMetadata.ts";

/**
 * Emits sw.js with its VERSION stamped from package.json at build time —
 * the manual bump in the worker source could (and did) drift behind
 * releases, leaving PWA users on stale caches.
 */
function serviceWorkerVersionPlugin() {
  let version = "0.0.0";
  let template = "";
  return {
    name: "stitchcode-sw-version",
    apply: "build",
    buildStart() {
      version = JSON.parse(readFileSync("./package.json", "utf8")).version;
      template = readFileSync("./scripts/sw.template.js", "utf8");
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template.replace("__SW_VERSION__", `v${version}`),
      });
    },
  };
}

const b2bData = loadB2BData();
const b2bInputs = Object.fromEntries(
  b2bData.pages.map((page) => [page.slug, `${page.slug}/index.html`]),
);

/**
 * Pre-renders complete semantic HTML for every B2B landing page and 404.html
 * before Vite's HTML asset pipeline runs, so Vite bundles `/src/landing.css`
 * with relative `../assets/...` links under `--base=./` while emitting zero
 * inline executable scripts.
 */
function b2bLandingPagesPlugin() {
  return {
    name: "stitchcode-b2b-landing-pages",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const normalizedPath = ctx.path.replaceAll("\\", "/");
        if (normalizedPath === "/404.html" || normalizedPath.endsWith("/404.html")) {
          return render404Page(loadB2BData());
        }
        const data = loadB2BData();
        const match = data.pages.find(
          (page) =>
            normalizedPath === `/${page.slug}/index.html` ||
            normalizedPath === `/${page.slug}/`,
        );
        if (match) {
          return renderB2BLandingPage(data, match.slug);
        }
        return html;
      },
    },
  };
}

/**
 * Emits a build-time route-manifest.json and synchronized sitemap.xml from
 * the single-source-of-truth route registry in src/data/b2bPages.json.
 */
function routeManifestPlugin() {
  return {
    name: "stitchcode-route-manifest",
    apply: "build",
    generateBundle() {
      const manifest = buildRouteManifest(loadB2BData());
      this.emitFile({
        type: "asset",
        fileName: "route-manifest.json",
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: buildSitemapXml(manifest),
      });
    },
  };
}

/**
 * Injects the single-source schema.org JSON-LD @graph into the root index.html
 * (while B2B landing pages embed their own page-specific JSON-LD graphs and
 * routeManifestPlugin emits the complete multi-page sitemap.xml).
 */
function seoMetadataPlugin() {
  let version = "0.0.0";
  let siteUrl = DEFAULT_SITE_URL;
  return {
    name: "stitchcode-seo-metadata",
    apply: "build",
    buildStart() {
      version = JSON.parse(readFileSync("./package.json", "utf8")).version;
      siteUrl = process.env.VITE_SITE_URL || process.env.SITE_URL || DEFAULT_SITE_URL;
    },
    transformIndexHtml(html, ctx) {
      const normalizedPath = ctx.path.replaceAll("\\", "/");
      if (normalizedPath !== "/index.html" && normalizedPath !== "/") {
        return html;
      }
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
  };
}

/**
 * The production index.html ships a strict CSP meta tag. In dev, Vite injects
 * an inline HMR/react-refresh preamble that CSP would block — so during
 * `vite` (serve mode only) this plugin swaps the meta tag for a relaxed one.
 */
function devCspPlugin() {
  return {
    name: "stitchcode-dev-csp",
    apply: "serve",
    transformIndexHtml(html) {
      return html.replace(
        /<meta http-equiv="Content-Security-Policy"[^>]*>/,
        '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\' blob:; style-src \'self\' \'unsafe-inline\'; img-src \'self\' blob: data:; font-src \'self\'; connect-src \'self\' ws: http://localhost:* http://127.0.0.1:*; base-uri \'self\'; object-src \'none\';" />',
      );
    },
  };
}

/**
 * Normalize VITE_SITE_URL to always end with a single trailing slash, falling
 * back to the default GitHub Pages origin when unset, blank, or slash-only.
 */
function resolveSiteUrl(raw) {
  const trimmed = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  return trimmed ? `${trimmed}/` : DEFAULT_SITE_URL;
}

/**
 * Injects the canonical site origin and same-host og-image.png URL into
 * index.html during both serve and build.
 */
function siteMetaPlugin() {
  let siteUrl = DEFAULT_SITE_URL;
  return {
    name: "stitchcode-site-meta",
    configResolved(config) {
      siteUrl = resolveSiteUrl(process.env.VITE_SITE_URL ?? config.env?.VITE_SITE_URL);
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
    react({
      // React Compiler v1 — automatic memoisation (keeps Babel in the
      // pipeline just for this plugin; Oxc handles the rest).
      babel: { plugins: [["babel-plugin-react-compiler", {}]] },
    }),
    tailwindcss(),
    b2bLandingPagesPlugin(),
    siteMetaPlugin(),
    devCspPlugin(),
    serviceWorkerVersionPlugin(),
    routeManifestPlugin(),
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
        "404": "404.html",
        ...b2bInputs,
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
            { name: "vendor-ui", test: /node_modules[\\/](@radix-ui|lucide-react|@dnd-kit)[\\/]/ },
            { name: "vendor-dompurify", test: /node_modules[\\/]dompurify[\\/]/ },
            {
              name: "vendor-barcode-detector",
              test: /node_modules[\\/](barcode-detector|zxing-wasm)[\\/]/,
            },
          ],
        },
      },
    },
    copyPublicDir: true,
    chunkSizeWarningLimit: 600,
  },
});
