import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import createDOMPurify from "dompurify";
import { JSDOM } from "jsdom";
import { build } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distIndexPath = path.join(rootDir, "dist", "index.html");
const ssrOutDir = path.join(rootDir, "node_modules", ".vite-ssr-tmp");

try {
  await build({
    root: rootDir,
    logLevel: "warn",
    build: {
      ssr: path.join(rootDir, "src", "entry-server.tsx"),
      outDir: ssrOutDir,
      emptyOutDir: true,
      copyPublicDir: false,
      minify: false,
      rolldownOptions: {
        output: {
          entryFileNames: "entry-server.mjs",
        },
      },
    },
  });

  const entryUrl = pathToFileURL(path.join(ssrOutDir, "entry-server.mjs")).href;
  const { render } = await import(entryUrl);
  if (typeof render !== "function") {
    throw new Error("SSR entry did not export a render() function");
  }

  const { window: jsdomWindow } = new JSDOM("");
  const domPurify = createDOMPurify(jsdomWindow);
  const appHtml = render((svg) =>
    domPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } }),
  );
  if (!appHtml || !/<main[\s>]/i.test(appHtml) || !appHtml.includes("<h1")) {
    throw new Error("Pre-rendered HTML is missing expected <main> or <h1> content");
  }

  const template = readFileSync(distIndexPath, "utf8");
  const rootPlaceholder = '<div id="root"></div>';
  if (!template.includes(rootPlaceholder)) {
    throw new Error(`Expected ${rootPlaceholder} placeholder in dist/index.html`);
  }

  const outputHtml = template.replace(rootPlaceholder, () => `<div id="root">${appHtml}</div>`);

  // Guardrail: never emit executable inline <script> tags (strict CSP script-src 'self' blob:)
  const scriptTags = outputHtml.match(/<script\b[^>]*>/gi) ?? [];
  const inlineScripts = scriptTags.filter(
    (tag) => !/\bsrc\s*=/i.test(tag) && !/\btype\s*=\s*["']application\/ld\+json["']/i.test(tag),
  );
  if (inlineScripts.length > 0) {
    throw new Error(`Pre-rendered HTML contains disallowed inline <script> tag(s): ${inlineScripts.join(", ")}`);
  }

  writeFileSync(distIndexPath, outputHtml, "utf8");
  console.log(`Pre-rendered dist/index.html (${appHtml.length} bytes injected into #root)`);
} finally {
  rmSync(ssrOutDir, { recursive: true, force: true });
}
