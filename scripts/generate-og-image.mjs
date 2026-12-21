import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const SVG_PATH = path.join(ROOT, "docs/assets/og-image.svg");
const OUTPUT_PATHS = [
  path.join(ROOT, "public/og-image.png"),
  path.join(ROOT, "docs/assets/og-image.png"),
];

const WIDTH = 1200;
const HEIGHT = 630;
const FRAME_RIGHT_X = 1174;
const SAFE_MARGIN_PX = 48;

function loadFontDataUri(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  const base64 = readFileSync(fullPath).toString("base64");
  return `data:font/woff2;base64,${base64}`;
}

function buildFontCss() {
  const interWoff2 = loadFontDataUri(
    "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  );
  const jetbrains400 = loadFontDataUri(
    "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
  );
  const jetbrains500 = loadFontDataUri(
    "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2",
  );
  const jetbrains700 = loadFontDataUri(
    "node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2",
  );

  return `
@font-face {
  font-family: 'Inter Variable';
  font-style: normal;
  font-weight: 100 900;
  src: url('${interWoff2}') format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  src: url('${jetbrains400}') format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 500;
  src: url('${jetbrains500}') format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 700;
  src: url('${jetbrains700}') format('woff2');
}
`;
}

function resolveChromiumExecutable() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }

  const defaultPath = chromium.executablePath();
  if (defaultPath && existsSync(defaultPath)) {
    return undefined;
  }

  const cacheDir =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    path.join(os.homedir(), ".cache/ms-playwright");
  if (existsSync(cacheDir)) {
    const entries = readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      const candidates = [
        path.join(cacheDir, entry, "chrome-linux64/chrome"),
        path.join(cacheDir, entry, "chrome-linux/chrome"),
        path.join(cacheDir, entry, "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"),
        path.join(cacheDir, entry, "chrome-mac/Chromium.app/Contents/MacOS/Chromium"),
      ];
      for (const candidate of candidates) {
        if (existsSync(candidate)) {
          return candidate;
        }
      }
    }
  }

  for (const systemBin of [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ]) {
    if (existsSync(systemBin)) {
      return systemBin;
    }
  }

  return undefined;
}

async function generateOgImage() {
  const svgMarkup = readFileSync(SVG_PATH, "utf8");
  const fontCss = buildFontCss();

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <style>
      ${fontCss}
      * {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
      }
      html, body {
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
        overflow: hidden;
        background: #1C1C1A;
      }
      svg {
        display: block;
        width: ${WIDTH}px;
        height: ${HEIGHT}px;
      }
    </style>
  </head>
  <body>${svgMarkup}</body>
</html>`;

  const executablePath = resolveChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const page = await browser.newPage({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });

    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const metrics = await page.evaluate(() => {
      const loadedFamilies = [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => `${f.family} (${f.weight})`);
      const texts = [...document.querySelectorAll("svg text")].map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          text: el.textContent?.trim() ?? "",
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
          top: Math.round(rect.top * 10) / 10,
          bottom: Math.round(rect.bottom * 10) / 10,
        };
      });
      return { loadedFamilies, texts };
    });

    const maxAllowedRight = FRAME_RIGHT_X - SAFE_MARGIN_PX;
    for (const item of metrics.texts) {
      if (item.right > maxAllowedRight) {
        throw new Error(
          `Text "${item.text}" extends to x=${item.right}, exceeding safe right bound x=${maxAllowedRight}`,
        );
      }
    }

    const pngBuffer = await page.screenshot({
      type: "png",
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
    });

    for (const outPath of OUTPUT_PATHS) {
      writeFileSync(outPath, pngBuffer);
    }

    console.log(
      `Generated ${WIDTH}x${HEIGHT} OG image (${pngBuffer.length} bytes) with fonts: ${metrics.loadedFamilies.join(", ")}`,
    );
    for (const item of metrics.texts) {
      const margin = Math.round((FRAME_RIGHT_X - item.right) * 10) / 10;
      console.log(
        `  text "${item.text}": x=${item.left}..${item.right} (${margin}px from right dashed border)`,
      );
    }
  } finally {
    await browser.close();
  }
}

await generateOgImage();
