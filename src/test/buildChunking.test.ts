// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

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
  code?: string;
  moduleIds?: string[];
}

type OutputItem = OutputAsset | OutputChunk;

function assetToText(asset: OutputAsset): string {
  return typeof asset.source === "string"
    ? asset.source
    : new TextDecoder().decode(asset.source);
}

describe("production bundle chunking", () => {
  let outputs: OutputItem[] = [];

  beforeAll(async () => {
    const result = await build({
      configFile: resolve(process.cwd(), "vite.config.ts"),
      logLevel: "silent",
      build: {
        write: false,
      },
    });

    outputs = (Array.isArray(result) ? result : [result]).flatMap((bundle) =>
      "output" in bundle ? (bundle.output as OutputItem[]) : [],
    );
  }, 30_000);

  it("keeps barcode-detector and zxing-wasm off initial modulepreload while keeping dompurify static", () => {
    const indexHtmlAsset = outputs.find(
      (item): item is OutputAsset => item.type === "asset" && item.fileName === "index.html",
    );
    expect(indexHtmlAsset).toBeDefined();

    const indexHtml = assetToText(indexHtmlAsset!);

    const modulepreloads = Array.from(
      indexHtml.matchAll(/<link\b[^>]*rel=["']modulepreload["'][^>]*href=["']([^"']+)["'][^>]*>/g),
      (match) => match[1],
    );

    expect(modulepreloads.some((href) => /dompurify/i.test(href))).toBe(true);
    expect(modulepreloads.some((href) => /barcode-detector|zxing-wasm/i.test(href))).toBe(false);

    const entryChunk = outputs.find(
      (item): item is OutputChunk => item.type === "chunk" && item.isEntry,
    );
    expect(entryChunk).toBeDefined();
    expect(entryChunk!.imports.some((file) => /vendor-dompurify/.test(file))).toBe(true);
    expect(entryChunk!.imports.some((file) => /barcode-detector|zxing-wasm/i.test(file))).toBe(
      false,
    );
    expect(entryChunk!.dynamicImports.some((file) => /vendor-barcode-detector/.test(file))).toBe(
      true,
    );

    const lazyDecoderChunk = outputs.find(
      (item): item is OutputChunk =>
        item.type === "chunk" && /vendor-barcode-detector/.test(item.fileName),
    );
    expect(lazyDecoderChunk).toBeDefined();
  });

  it("emits only Latin font subsets with zero inlined data:font/ URLs and precaches all four Latin woff2 files", () => {
    const cssAsset = outputs.find(
      (item): item is OutputAsset =>
        item.type === "asset" && /^assets\/index-[^/]+\.css$/.test(item.fileName),
    );
    expect(cssAsset).toBeDefined();

    const css = assetToText(cssAsset!);
    expect(css).not.toMatch(/data:font\//i);

    const fontFaces = css.match(/@font-face\{[^}]*\}/g) ?? [];
    expect(fontFaces).toHaveLength(4);
    expect(fontFaces.some((rule) => /Inter Variable/.test(rule) && /inter-latin-wght-normal/.test(rule))).toBe(
      true,
    );
    for (const weight of ["400", "500", "700"]) {
      expect(
        fontFaces.some(
          (rule) =>
            /JetBrains Mono/.test(rule) &&
            new RegExp(`jetbrains-mono-latin-${weight}-normal`).test(rule),
        ),
      ).toBe(true);
    }

    const fontAssets = outputs
      .filter(
        (item): item is OutputAsset =>
          item.type === "asset" && /\.(woff2?|ttf|otf|eot)$/i.test(item.fileName),
      )
      .map((item) => item.fileName);

    expect(fontAssets.length).toBeGreaterThanOrEqual(4);
    expect(
      fontAssets.filter((name) => /(?:cyrillic|greek|vietnamese|latin-ext)/i.test(name)),
    ).toEqual([]);

    const swAsset = outputs.find(
      (item): item is OutputAsset => item.type === "asset" && item.fileName === "sw.js",
    );
    expect(swAsset).toBeDefined();

    const swSource = assetToText(swAsset!);
    for (const pattern of [
      /inter-latin-wght-normal-[^"']+\.woff2/,
      /jetbrains-mono-latin-400-normal-[^"']+\.woff2/,
      /jetbrains-mono-latin-500-normal-[^"']+\.woff2/,
      /jetbrains-mono-latin-700-normal-[^"']+\.woff2/,
    ]) {
      expect(swSource).toMatch(pattern);
    }
  });

  it("excludes radix-ui, @radix-ui, @floating-ui, and react-remove-scroll from package.json and production chunks", () => {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(allDeps.filter((dep) => /^@?radix-ui\b/.test(dep))).toEqual([]);

    const forbiddenModulePattern =
      /node_modules[\\/](?:radix-ui|@radix-ui|@floating-ui|react-remove-scroll)/;
    const chunks = outputs.filter((item): item is OutputChunk => item.type === "chunk");
    expect(chunks.length).toBeGreaterThan(0);

    for (const chunk of chunks) {
      const badModules = (chunk.moduleIds ?? []).filter((id) => forbiddenModulePattern.test(id));
      expect(badModules, `Chunk ${chunk.fileName} should not bundle radix-ui ecosystem`).toEqual([]);
      expect(chunk.code ?? "").not.toContain("data-radix-");
    }

    const vendorUiChunk = chunks.find((c) => /vendor-ui/.test(c.fileName));
    expect(vendorUiChunk).toBeDefined();
    expect((vendorUiChunk!.code ?? "").length).toBeLessThan(30_000);
  });
});
