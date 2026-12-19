import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Loads `scripts/sw.template.js` in a minimal ServiceWorker-like sandbox so we
 * test the real `pruneCaches()` code that ships in `dist/sw.js` (not a copy).
 */
async function runSwPrune(version: string, existingKeys: string[]): Promise<string[]> {
  const src = readFileSync(resolve(process.cwd(), "scripts/sw.template.js"), "utf8")
    .replace("__SW_VERSION__", version)
    .replace("__PRECACHE_ASSETS__", JSON.stringify(["./", "./index.html"]));

  const deleted: string[] = [];
  const listeners = new Map<string, (e: unknown) => void>();
  const selfMock = {
    location: { origin: "https://stitchcode.run" },
    registration: { navigationPreload: null },
    clients: { claim: async () => {} },
    skipWaiting: () => {},
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
  };
  const cachesMock = {
    keys: async () => [...existingKeys],
    delete: async (k: string) => {
      deleted.push(k);
      return true;
    },
    open: async () => ({ add: async () => {}, put: async () => {} }),
    match: async () => undefined,
  };

  const run = new Function("self", "caches", src);
  run(selfMock, cachesMock);

  const activate = listeners.get("activate");
  expect(activate).toBeDefined();
  let pending: Promise<unknown> | undefined;
  activate!({
    waitUntil: (p: Promise<unknown>) => {
      pending = p;
    },
  });
  await pending;
  return existingKeys.filter((k) => !deleted.includes(k));
}

describe("sw.template.js cache pruning", () => {
  it("keeps the current v-prefixed version and the newest previous generation, pruning older ones", async () => {
    const kept = await runSwPrune("v1.4.0", [
      "stitchcode-v1.2.3",
      "stitchcode-v1.3.0",
      "stitchcode-v1.4.0",
      "unrelated-cache",
    ]);
    expect(kept).toEqual(["stitchcode-v1.3.0", "stitchcode-v1.4.0", "unrelated-cache"]);
  });

  it("handles mixed legacy unprefixed and v-prefixed cache names", async () => {
    const kept = await runSwPrune("v1.4.0", [
      "stitchcode-1.0.0",
      "stitchcode-v1.3.0",
      "stitchcode-v1.4.0",
    ]);
    expect(kept).toEqual(["stitchcode-v1.3.0", "stitchcode-v1.4.0"]);
  });
});
