/* ------------------------------------------------------------------
 * RUN STITCHCODE — offline service worker
 *
 * VERSION and PRECACHE_ASSETS are injected at build time from package.json
 * and the Vite bundle (see vite.config.ts) — manual bumps can no longer drift
 * behind a release, and the local zxing_reader.wasm decoder is precached so
 * first-visit offline decoding works without waiting for a runtime fetch.
 *
 * Strategy:
 *   · page navigations  → network-first (with navigation preload), fall
 *                         back to the cached page; only ok responses cached
 *   · hashed assets     → cache-first (filenames change with each build)
 *   · same-origin only  · updates are user-approved, not forced
 * ------------------------------------------------------------------ */
const VERSION = "__SW_VERSION__";
const CACHE = `stitchcode-${VERSION}`;
const PRECACHE_ASSETS = __PRECACHE_ASSETS__;

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("install", (event) => {
  /* precache the app shell and core bundle (JS/CSS/WASM) so first-run offline
     works; individual failures don't block installation */
  const urls = Array.isArray(PRECACHE_ASSETS) && PRECACHE_ASSETS.length > 0
    ? PRECACHE_ASSETS
    : ["./", "./index.html"];
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.allSettled(
          urls.map((u) => cache.add(new Request(u, { cache: "reload" }))),
        ),
      ),
  );
});

/** Compare semver tags with optional leading "v" and optional "-<buildHash>" suffix. */
function compareVersions(a, b) {
  const [aBase, aSuffix = ""] = a.replace(/^v/, "").split("-", 2);
  const [bBase, bSuffix = ""] = b.replace(/^v/, "").split("-", 2);
  const pa = aBase.split(".").map(Number);
  const pb = bBase.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return aSuffix.localeCompare(bSuffix);
}

/** Keep only the current generation and the single most recent previous one —
 *  open tabs running the old worker can still fetch their old hashed assets. */
async function pruneCaches() {
  const keys = await caches.keys();
  const previous = keys
    .filter((k) => k.startsWith("stitchcode-"))
    .map((k) => k.slice("stitchcode-".length))
    .filter((v) => /^v?\d+\.\d+\.\d+(?:-[0-9a-zA-Z._-]+)?$/.test(v) && v !== VERSION)
    .sort(compareVersions);
  const keep = new Set([VERSION]);
  if (previous.length > 0) keep.add(previous[previous.length - 1]);
  await Promise.all(
    keys
      .filter((k) => k.startsWith("stitchcode-") && !keep.has(k.slice("stitchcode-".length)))
      .map((k) => caches.delete(k)),
  );
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await pruneCaches();
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => {});
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  let reqOrigin;
  try {
    reqOrigin = new URL(request.url).origin;
  } catch {
    return;
  }
  if (reqOrigin !== self.location.origin) return;

  /* Whole-page loads: fresh when possible, cached copy when offline.
     Only cache HTML documents under canonical ./index.html so Web Share Target
     query strings (?url=...) are never stored and non-HTML navigations
     (/llms.txt, /sitemap.xml, /robots.txt, /.well-known/ard.json) never
     overwrite the offline app shell. */
  if (request.mode === "navigate") {
    const isHtmlResponse = (res) => {
      if (!res || !res.ok) return false;
      const ct = res.headers && typeof res.headers.get === "function"
        ? (res.headers.get("content-type") || "")
        : "";
      return ct === "" || ct.toLowerCase().includes("text/html");
    };
    event.respondWith(
      (async () => {
        try {
          const preloaded = await event.preloadResponse;
          if (preloaded) {
            if (isHtmlResponse(preloaded)) {
              const copy = preloaded.clone();
              event.waitUntil(
                caches.open(CACHE).then((cache) => cache.put("./index.html", copy)).catch(() => {}),
              );
            }
            return preloaded;
          }
          const response = await fetch(request);
          if (isHtmlResponse(response)) {
            const copy = response.clone();
            event.waitUntil(
              caches.open(CACHE).then((cache) => cache.put("./index.html", copy)).catch(() => {}),
            );
          }
          return response;
        } catch {
          const hit =
            (await caches.match("./index.html", { ignoreVary: true })) ||
            (await caches.match("./", { ignoreVary: true }));
          return (
            hit ||
            new Response("Offline and no cached copy yet — connect once, then reload.", {
              status: 503,
              headers: { "Content-Type": "text/plain" },
            })
          );
        }
      })(),
    );
    return;
  }

  /* Everything else (scripts, styles, fonts, wasm): serve from cache, refill
     from same-origin on cache miss. ignoreVary prevents servers emitting
     Vary: Origin / Accept-Encoding from breaking precached crossorigin
     module scripts and @font-face lookups when offline. */
  event.respondWith(
    (async () => {
      const current = await caches.open(CACHE);
      const hit =
        (await current.match(request, { ignoreVary: true })) ||
        (await caches.match(request, { ignoreVary: true }));
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        current.put(request, copy).catch(() => {});
      }
      return response;
    })(),
  );
});
