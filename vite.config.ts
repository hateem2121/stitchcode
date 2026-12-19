import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";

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

export default defineConfig({
  plugins: [
    react(),
    // React Compiler v1 — @vitejs/plugin-react v6 moved default transforms to Oxc
    // and removed its inline `babel` option; @rolldown/plugin-babel runs the compiler.
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    devCspPlugin(),
    serviceWorkerVersionPlugin(),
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
    rollupOptions: {
      input: {
        index: "index.html",
      },
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "vendor-motion", test: /node_modules[\\/](motion|framer-motion)[\\/]/ },
            { name: "vendor-ui", test: /node_modules[\\/](radix-ui|@radix-ui|lucide-react)[\\/]/ },
            { name: "vendor-qr", test: /node_modules[\\/](qrcode|dompurify|barcode-detector|zxing-wasm|fflate)[\\/]/ },
          ],
        },
      },
    },
    copyPublicDir: true,
    chunkSizeWarningLimit: 600,
  },
});
