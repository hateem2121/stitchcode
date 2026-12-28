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

  it("handles build-hashed cache keys (vX.Y.Z-<hash>) and retains only current + single most recent generation", async () => {
    const kept = await runSwPrune("v1.4.0-deadbeef", [
      "stitchcode-v1.3.0",
      "stitchcode-v1.4.0-00112233",
      "stitchcode-v1.4.0-aabbccdd",
      "stitchcode-v1.4.0-deadbeef",
    ]);
    expect(kept).toEqual(["stitchcode-v1.4.0-aabbccdd", "stitchcode-v1.4.0-deadbeef"]);
  });

  it("matches precached module/font assets with ignoreVary so Vary: Origin headers never break offline reload", async () => {
    const src = readFileSync(resolve(process.cwd(), "scripts/sw.template.js"), "utf8")
      .replace("__SW_VERSION__", "v1.4.0")
      .replace("__PRECACHE_ASSETS__", JSON.stringify(["./", "./index.html"]));

    const matchCalls: Array<{ opts: unknown }> = [];
    const listeners = new Map<string, (e: unknown) => void>();
    const selfMock = {
      location: { origin: "http://localhost:4173" },
      registration: { navigationPreload: null },
      clients: { claim: async () => {} },
      skipWaiting: () => {},
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    };
    const fakeResponse = { ok: true, status: 200 };
    const cachesMock = {
      keys: async () => [],
      delete: async () => true,
      open: async () => ({ add: async () => {}, put: async () => {}, match: async () => undefined }),
      match: async (_req: unknown, opts?: unknown) => {
        matchCalls.push({ opts });
        return opts && (opts as { ignoreVary?: boolean }).ignoreVary ? fakeResponse : undefined;
      },
    };

    const run = new Function("self", "caches", src);
    run(selfMock, cachesMock);

    const onFetch = listeners.get("fetch");
    expect(onFetch).toBeDefined();
    let responded: Promise<unknown> | undefined;
    onFetch!({
      request: {
        method: "GET",
        mode: "cors",
        url: "http://localhost:4173/assets/index-abc.js",
      },
      respondWith: (p: Promise<unknown>) => {
        responded = p;
      },
    });
    const res = await responded;
    expect(res).toBe(fakeResponse);
    expect(matchCalls[0]?.opts).toEqual({ ignoreVary: true });
  });

  it("ignores cross-origin prefix spoofing and checks current cache before older caches", async () => {
    const src = readFileSync(resolve(process.cwd(), "scripts/sw.template.js"), "utf8")
      .replace("__SW_VERSION__", "v1.4.0")
      .replace("__PRECACHE_ASSETS__", JSON.stringify(["./", "./index.html"]));

    const listeners = new Map<string, (e: unknown) => void>();
    const selfMock = {
      location: { origin: "http://localhost:4173" },
      registration: { navigationPreload: null },
      clients: { claim: async () => {} },
      skipWaiting: () => {},
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    };
    const currentHit = { ok: true, from: "current" };
    const staleHit = { ok: true, from: "stale" };
    const cachesMock = {
      keys: async () => [],
      delete: async () => true,
      open: async () => ({
        add: async () => {},
        put: async () => {},
        match: async () => currentHit,
      }),
      match: async () => staleHit,
    };

    const run = new Function("self", "caches", src);
    run(selfMock, cachesMock);
    const onFetch = listeners.get("fetch")!;

    // Prefix-spoofed cross-origin URL must be ignored (respondWith NOT called)
    let spoofHandled = false;
    onFetch({
      request: { method: "GET", mode: "cors", url: "http://localhost:4173.evil.com/x.js" },
      respondWith: () => {
        spoofHandled = true;
      },
    });
    expect(spoofHandled).toBe(false);

    // Same-origin URL prefers current CACHE over older caches
    let responded: Promise<unknown> | undefined;
    onFetch({
      request: { method: "GET", mode: "cors", url: "http://localhost:4173/manifest.webmanifest" },
      respondWith: (p: Promise<unknown>) => {
        responded = p;
      },
    });
    expect(await responded).toBe(currentHit);
  });

  it("caches share-target query navigations under canonical ./index.html and ignores cache.put rejections", async () => {
    const src = readFileSync(resolve(process.cwd(), "scripts/sw.template.js"), "utf8")
      .replace("__SW_VERSION__", "v1.4.0")
      .replace("__PRECACHE_ASSETS__", JSON.stringify(["./", "./index.html"]));

    const putKeys: unknown[] = [];
    const listeners = new Map<string, (e: unknown) => void>();
    const selfMock = {
      location: { origin: "http://localhost:4173" },
      registration: { navigationPreload: null },
      clients: { claim: async () => {} },
      skipWaiting: () => {},
      addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    };
    const netResponse = {
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Type": "text/html; charset=utf-8" }),
      clone: () => ({ ok: true, status: 200 }),
    };
    const txtResponse = {
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Type": "text/plain; charset=utf-8" }),
      clone: () => ({ ok: true, status: 200 }),
    };
    const cachesMock = {
      keys: async () => [],
      delete: async () => true,
      open: async () => ({
        add: async () => {},
        put: async (k: unknown) => {
          putKeys.push(k);
          throw new Error("QuotaExceededError");
        },
        match: async () => undefined,
      }),
      match: async () => undefined,
    };
    const fetchMock = async (req: { url: string }) =>
      req.url.endsWith("/llms.txt") ? txtResponse : netResponse;

    const run = new Function("self", "caches", "fetch", src);
    run(selfMock, cachesMock, fetchMock);
    const onFetch = listeners.get("fetch")!;

    let responded: Promise<unknown> | undefined;
    const waited: Promise<unknown>[] = [];
    onFetch({
      request: {
        method: "GET",
        mode: "navigate",
        url: "http://localhost:4173/?url=https%3A%2F%2Fsecret.example%2Ftoken",
      },
      preloadResponse: Promise.resolve(undefined),
      waitUntil: (p: Promise<unknown>) => {
        waited.push(p);
      },
      respondWith: (p: Promise<unknown>) => {
        responded = p;
      },
    });
    const res = await responded;
    await Promise.all(waited);
    expect(res).toBe(netResponse);
    // Stored strictly under canonical ./index.html — never the query string URL
    expect(putKeys).toEqual(["./index.html"]);

    // Non-HTML navigation (/llms.txt) must NEVER overwrite ./index.html in Cache Storage
    putKeys.length = 0;
    let txtResponded: Promise<unknown> | undefined;
    onFetch({
      request: {
        method: "GET",
        mode: "navigate",
        url: "http://localhost:4173/llms.txt",
      },
      preloadResponse: Promise.resolve(undefined),
      waitUntil: (p: Promise<unknown>) => {
        waited.push(p);
      },
      respondWith: (p: Promise<unknown>) => {
        txtResponded = p;
      },
    });
    expect(await txtResponded).toBe(txtResponse);
    await Promise.all(waited);
    expect(putKeys).toEqual([]);
  });
});
