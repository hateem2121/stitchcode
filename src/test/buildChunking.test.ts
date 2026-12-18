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
      configFile: resolve(process.cwd(), "vite.config.js"),
      logLevel: "silent",
      build: {
        write: false,
      },
    });

    const outputs = (Array.isArray(result) ? result : [result]).flatMap(
      (bundle) => ("output" in bundle ? (bundle.output as OutputItem[]) : []),
    );

    const indexHtmlAsset = outputs.find(
      (item): item is OutputAsset =>
        item.type === "asset" && item.fileName === "index.html",
    );
    expect(indexHtmlAsset).toBeDefined();

    const indexHtml =
      typeof indexHtmlAsset!.source === "string"
        ? indexHtmlAsset!.source
        : new TextDecoder().decode(indexHtmlAsset!.source);

    const modulepreloads = Array.from(
      indexHtml.matchAll(
        /<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["'][^>]*>/g,
      ),
      (match) => match[1],
    );

    expect(modulepreloads.some((href) => /dompurify/i.test(href))).toBe(true);
    expect(
      modulepreloads.some((href) => /barcode-detector|zxing-wasm/i.test(href)),
    ).toBe(false);

    const entryChunk = outputs.find(
      (item): item is OutputChunk => item.type === "chunk" && item.isEntry,
    );
    expect(entryChunk).toBeDefined();
    expect(
      entryChunk!.imports.some((file) => /vendor-dompurify/.test(file)),
    ).toBe(true);
    expect(
      entryChunk!.imports.some((file) =>
        /barcode-detector|zxing-wasm/i.test(file),
      ),
    ).toBe(false);
    expect(
      entryChunk!.dynamicImports.some((file) =>
        /vendor-barcode-detector/.test(file),
      ),
    ).toBe(true);

    const lazyDecoderChunk = outputs.find(
      (item): item is OutputChunk =>
        item.type === "chunk" && /vendor-barcode-detector/.test(item.fileName),
    );
    expect(lazyDecoderChunk).toBeDefined();
  }, 30_000);
});
