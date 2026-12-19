// @vitest-environment node
import { resolve } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";

interface OutputAsset {
  type: "asset";
  fileName: string;
  source: string | Uint8Array;
}

interface OutputChunk {
  type: "chunk";
  fileName: string;
  isEntry: boolean;
  imports: string[];
  dynamicImports: string[];
}

type OutputItem = OutputAsset | OutputChunk;

describe("production bundle chunking", () => {
  it("keeps barcode-detector and zxing-wasm off initial modulepreload while keeping dompurify static", async () => {
    const result = await build({
      configFile: resolve(process.cwd(), "vite.config.ts"),
      logLevel: "silent",
      build: {
        write: false,
      },
    });

    const outputs = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
      "output" in bundle ? (bundle.output as OutputItem[]) : [],
    );

    const indexHtmlAsset = outputs.find(
      (item): item is OutputAsset => item.type === "asset" && item.fileName === "index.html",
    );
    expect(indexHtmlAsset).toBeDefined();

    const indexHtml =
      typeof indexHtmlAsset!.source === "string"
        ? indexHtmlAsset!.source
        : new TextDecoder().decode(indexHtmlAsset!.source);

    const modulepreloads = Array.from(
      indexHtml.matchAll(/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["'][^>]*>/g),
      (match) => match[1],
    );

    expect(modulepreloads.some((href) => /dompurify/i.test(href))).toBe(true);
    expect(modulepreloads.some((href) => /barcode-detector|zxing-wasm/i.test(href))).toBe(false);
    expect(modulepreloads.some((href) => /vendor-fflate/i.test(href))).toBe(false);
    expect(modulepreloads.some((href) => /BatchPanel/i.test(href))).toBe(false);
    expect(modulepreloads.some((href) => /assets\/pdf-[^/]+\.js$/i.test(href))).toBe(false);

    const entryChunk = outputs.find(
      (item): item is OutputChunk => item.type === "chunk" && item.isEntry,
    );
    expect(entryChunk).toBeDefined();
    expect(entryChunk!.imports.some((file) => /vendor-dompurify/.test(file))).toBe(true);
    expect(entryChunk!.imports.some((file) => /barcode-detector|zxing-wasm/i.test(file))).toBe(
      false,
    );
    expect(entryChunk!.imports.some((file) => /vendor-fflate|BatchPanel/i.test(file))).toBe(false);
    expect(entryChunk!.imports.some((file) => /assets\/pdf-[^/]+\.js$/i.test(file))).toBe(false);
    expect(entryChunk!.dynamicImports.some((file) => /vendor-barcode-detector/.test(file))).toBe(
      true,
    );
    expect(entryChunk!.dynamicImports.some((file) => /BatchPanel/.test(file))).toBe(true);
    expect(entryChunk!.dynamicImports.some((file) => /assets\/pdf-[^/]+\.js$/i.test(file))).toBe(
      true,
    );

    const lazyDecoderChunk = outputs.find(
      (item): item is OutputChunk =>
        item.type === "chunk" && /vendor-barcode-detector/.test(item.fileName),
    );
    expect(lazyDecoderChunk).toBeDefined();

    const lazyFflateChunk = outputs.find(
      (item): item is OutputChunk => item.type === "chunk" && /vendor-fflate/.test(item.fileName),
    );
    const lazyBatchChunk = outputs.find(
      (item): item is OutputChunk => item.type === "chunk" && /BatchPanel/.test(item.fileName),
    );
    const lazyPdfChunk = outputs.find(
      (item): item is OutputChunk =>
        item.type === "chunk" && /assets\/pdf-[^/]+\.js$/i.test(item.fileName),
    );
    expect(lazyFflateChunk).toBeDefined();
    expect(lazyBatchChunk).toBeDefined();
    expect(lazyPdfChunk).toBeDefined();

    const swAsset = outputs.find(
      (item): item is OutputAsset => item.type === "asset" && item.fileName === "sw.js",
    );
    expect(swAsset).toBeDefined();
    const swSource =
      typeof swAsset!.source === "string"
        ? swAsset!.source
        : new TextDecoder().decode(swAsset!.source);
    const precacheMatch = swSource.match(/const\s+PRECACHE_ASSETS\s*=\s*(\[[^\n]*\]);/);
    expect(precacheMatch).not.toBeNull();
    const precacheAssets = JSON.parse(precacheMatch![1]) as string[];
    expect(precacheAssets).toContain(`./${lazyFflateChunk!.fileName}`);
    expect(precacheAssets).toContain(`./${lazyBatchChunk!.fileName}`);
    expect(precacheAssets).toContain(`./${lazyPdfChunk!.fileName}`);
  }, 30_000);
});
