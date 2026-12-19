// @vitest-environment node
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appUrlModulePath = path.resolve(__dirname, "../../electron/appUrl.cjs");
const mainModulePath = path.resolve(__dirname, "../../electron/main.cjs");

interface AppUrlModule {
  parseDevUrl: (devUrl: string | undefined) => string | undefined;
  parseDevOrigin: (devUrl: string | undefined) => string | null;
  createIsAppUrl: (devUrl: string | undefined) => (url: string) => boolean;
  isAppUrl: (url: string, devUrl?: string) => boolean;
}

const { parseDevUrl, parseDevOrigin, createIsAppUrl, isAppUrl } =
  require(appUrlModulePath) as AppUrlModule;

describe("electron/appUrl.cjs", () => {
  describe("parseDevUrl", () => {
    it("returns normalized URL for valid http/https loopback dev URLs", () => {
      expect(parseDevUrl("http://localhost:3000")).toBe("http://localhost:3000/");
      expect(parseDevUrl("http://localhost:3000/app?x=1")).toBe("http://localhost:3000/app?x=1");
      expect(parseDevUrl("https://127.0.0.1:8443/")).toBe("https://127.0.0.1:8443/");
      expect(parseDevUrl("http://[::1]:3000")).toBe("http://[::1]:3000/");
      expect(parseDevUrl("http://LOCALHOST:3000/")).toBe("http://localhost:3000/");
    });

    it("returns undefined for unset, malformed, non-http(s), non-loopback, or credentialed dev URLs", () => {
      expect(parseDevUrl(undefined)).toBeUndefined();
      expect(parseDevUrl("")).toBeUndefined();
      expect(parseDevUrl("   ")).toBeUndefined();
      expect(parseDevUrl("not-a-url")).toBeUndefined();
      expect(parseDevUrl("file:///tmp/canary.html")).toBeUndefined();
      expect(parseDevUrl("javascript:alert(1)")).toBeUndefined();
      expect(parseDevUrl("app://local")).toBeUndefined();
      expect(parseDevUrl("https://canary.invalid")).toBeUndefined();
      expect(parseDevUrl("http://localhost.evil.com:3000")).toBeUndefined();
      expect(parseDevUrl("http://user:pass@localhost:3000")).toBeUndefined();
    });
  });

  describe("parseDevOrigin", () => {
    it("extracts normalized origin for valid http/https loopback dev URLs", () => {
      expect(parseDevOrigin("http://localhost:3000")).toBe("http://localhost:3000");
      expect(parseDevOrigin("http://localhost:3000/app?x=1")).toBe("http://localhost:3000");
      expect(parseDevOrigin("https://127.0.0.1:8443/")).toBe("https://127.0.0.1:8443");
      expect(parseDevOrigin("http://[::1]:3000/")).toBe("http://[::1]:3000");
    });

    it("returns null for unset, malformed, non-http(s), non-loopback, or credentialed dev URLs", () => {
      expect(parseDevOrigin(undefined)).toBeNull();
      expect(parseDevOrigin("")).toBeNull();
      expect(parseDevOrigin("not-a-url")).toBeNull();
      expect(parseDevOrigin("file:///tmp/canary.html")).toBeNull();
      expect(parseDevOrigin("javascript:alert(1)")).toBeNull();
      expect(parseDevOrigin("app://local")).toBeNull();
      expect(parseDevOrigin("https://canary.invalid")).toBeNull();
      expect(parseDevOrigin("http://localhost.evil.com:3000")).toBeNull();
      expect(parseDevOrigin("http://user:pass@localhost:3000")).toBeNull();
    });
  });

  describe("development mode (ELECTRON_RENDERER_URL set)", () => {
    const devIsAppUrl = createIsAppUrl("http://localhost:3000");

    it("allows URLs with exact matching origin and no credentials", () => {
      expect(devIsAppUrl("http://localhost:3000/")).toBe(true);
      expect(devIsAppUrl("http://localhost:3000/index.html?mode=qr#top")).toBe(true);
      expect(isAppUrl("http://localhost:3000/", "http://localhost:3000")).toBe(true);
    });

    it("rejects userinfo authority tricks and port-prefix URLs", () => {
      expect(devIsAppUrl("http://localhost:3000@example.test/")).toBe(false);
      expect(devIsAppUrl("http://localhost:30001/")).toBe(false);
      expect(devIsAppUrl("http://user:pass@localhost:3000/")).toBe(false);
      expect(devIsAppUrl("http://user@localhost:3000/")).toBe(false);
    });

    it("rejects scheme mismatches, other hosts, and production app:// URLs", () => {
      expect(devIsAppUrl("https://localhost:3000/")).toBe(false);
      expect(devIsAppUrl("http://example.test/")).toBe(false);
      expect(devIsAppUrl("app://local/index.html")).toBe(false);
      expect(devIsAppUrl("javascript:alert(1)")).toBe(false);
    });

    it("rejects malformed URLs without throwing", () => {
      expect(devIsAppUrl("")).toBe(false);
      expect(devIsAppUrl("not a url")).toBe(false);
      expect(devIsAppUrl("://broken")).toBe(false);
    });

    it("fails closed when ELECTRON_RENDERER_URL is invalid", () => {
      const brokenDev = createIsAppUrl("not-a-valid-url");
      expect(brokenDev("http://localhost:3000/")).toBe(false);
      expect(brokenDev("app://local/index.html")).toBe(false);

      const jsDev = createIsAppUrl("javascript:alert(1)");
      expect(jsDev("javascript:alert(1)")).toBe(false);
      expect(jsDev("app://local/index.html")).toBe(false);

      const remoteDev = createIsAppUrl("https://canary.invalid");
      expect(remoteDev("https://canary.invalid/")).toBe(false);
      expect(remoteDev("app://local/index.html")).toBe(false);
    });
  });

  describe("production mode (ELECTRON_RENDERER_URL unset)", () => {
    const prodIsAppUrl = createIsAppUrl(undefined);

    it("allows app://local URLs without credentials", () => {
      expect(prodIsAppUrl("app://local/index.html")).toBe(true);
      expect(prodIsAppUrl("app://local/")).toBe(true);
      expect(prodIsAppUrl("app://local/assets/main.js?v=1")).toBe(true);
      expect(isAppUrl("app://local/index.html")).toBe(true);
    });

    it("rejects untrusted hosts, ports, userinfo, and other schemes", () => {
      expect(prodIsAppUrl("app://untrusted.example/index.html")).toBe(false);
      expect(prodIsAppUrl("app://local:8080/index.html")).toBe(false);
      expect(prodIsAppUrl("app://user@local/index.html")).toBe(false);
      expect(prodIsAppUrl("app://local@untrusted.example/index.html")).toBe(false);
      expect(prodIsAppUrl("app:///index.html")).toBe(false);
      expect(prodIsAppUrl("http://localhost:3000/")).toBe(false);
      expect(prodIsAppUrl("file:///index.html")).toBe(false);
    });

    it("rejects malformed URLs without throwing", () => {
      expect(prodIsAppUrl("")).toBe(false);
      expect(prodIsAppUrl("not a url")).toBe(false);
      expect(prodIsAppUrl("app://[bad")).toBe(false);
    });
  });
});

interface MockElectronHarness {
  emitWebContentsCreated: (url: string) => boolean;
  invokeAppProtocol: (requestUrl: string) => Promise<Response> | Response;
  isAppUrl: (url: string) => boolean;
  loadedUrls: string[];
  netFetch: ReturnType<typeof vi.fn>;
  cleanup: () => void;
}

interface MockElectronOptions {
  isPackaged?: boolean;
}

async function loadMainWithMockElectron(
  rendererUrl: string | undefined,
  options: MockElectronOptions = {},
): Promise<MockElectronHarness> {
  const { isPackaged = false } = options;
  const prevRendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl === undefined) {
    delete process.env.ELECTRON_RENDERER_URL;
  } else {
    process.env.ELECTRON_RENDERER_URL = rendererUrl;
  }

  const appListeners = new Map<string, Array<(...args: unknown[]) => void>>();
  let appProtocolHandler: ((request: { url: string }) => Response | Promise<Response>) | null =
    null;
  const loadedUrls: string[] = [];
  const netFetch = vi.fn(async () => new Response("ok", { status: 200 }));

  const mockElectron = {
    app: {
      name: "StitchCode",
      isPackaged,
      on: (event: string, listener: (...args: unknown[]) => void) => {
        const list = appListeners.get(event) ?? [];
        list.push(listener);
        appListeners.set(event, list);
      },
      whenReady: () => Promise.resolve(),
      quit: vi.fn(),
    },
    BrowserWindow: class {
      webContents = { setWindowOpenHandler: vi.fn() };
      loadURL = vi.fn((url: string) => {
        loadedUrls.push(url);
      });
      static getAllWindows() {
        return [];
      }
    },
    Menu: {
      buildFromTemplate: vi.fn(),
      setApplicationMenu: vi.fn(),
    },
    net: {
      fetch: netFetch,
    },
    protocol: {
      registerSchemesAsPrivileged: vi.fn(),
      handle: (
        scheme: string,
        handler: (request: { url: string }) => Response | Promise<Response>,
      ) => {
        if (scheme === "app") {
          appProtocolHandler = handler;
        }
      },
    },
    session: {
      defaultSession: {
        setPermissionRequestHandler: vi.fn(),
        webRequest: {
          onHeadersReceived: vi.fn(),
        },
      },
    },
    shell: {
      openExternal: vi.fn(async () => {}),
    },
  };

  // Intercept `require('electron')` via Node's Module._load
  const Module = require("node:module") as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = Module._load;
  Module._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === "electron") {
      return mockElectron;
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  delete require.cache[mainModulePath];
  let exportedMain: { isAppUrl: (url: string) => boolean };
  try {
    exportedMain = require(mainModulePath) as { isAppUrl: (url: string) => boolean };
    // Let app.whenReady().then(...) register protocol.handle('app', ...)
    await Promise.resolve();
    await Promise.resolve();
  } finally {
    Module._load = originalLoad;
  }

  return {
    emitWebContentsCreated(targetUrl: string): boolean {
      const contentsListeners = new Map<string, Array<(...args: unknown[]) => void>>();
      const mockContents = {
        on: (event: string, listener: (...args: unknown[]) => void) => {
          const list = contentsListeners.get(event) ?? [];
          list.push(listener);
          contentsListeners.set(event, list);
        },
      };
      for (const listener of appListeners.get("web-contents-created") ?? []) {
        listener({}, mockContents);
      }

      let prevented = false;
      const navEvent = {
        preventDefault: () => {
          prevented = true;
        },
      };
      for (const listener of contentsListeners.get("will-navigate") ?? []) {
        listener(navEvent, targetUrl);
      }
      return prevented;
    },
    invokeAppProtocol(requestUrl: string) {
      if (!appProtocolHandler) {
        throw new Error("protocol.handle('app', ...) was not registered");
      }
      return appProtocolHandler({ url: requestUrl });
    },
    isAppUrl: exportedMain.isAppUrl,
    loadedUrls,
    netFetch,
    cleanup() {
      delete require.cache[mainModulePath];
      if (prevRendererUrl === undefined) {
        delete process.env.ELECTRON_RENDERER_URL;
      } else {
        process.env.ELECTRON_RENDERER_URL = prevRendererUrl;
      }
    },
  };
}

describe("electron/main.cjs integration", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("blocks bypassed dev URLs and allows http://localhost:3000/ in dev mode", async () => {
    const harness = await loadMainWithMockElectron("http://localhost:3000");
    cleanups.push(harness.cleanup);

    expect(harness.loadedUrls).toEqual(["http://localhost:3000/"]);
    expect(harness.emitWebContentsCreated("http://localhost:3000@example.test/")).toBe(true);
    expect(harness.emitWebContentsCreated("http://localhost:30001/")).toBe(true);
    expect(harness.emitWebContentsCreated("http://localhost:3000/")).toBe(false);
  });

  it("ignores ELECTRON_RENDERER_URL in packaged builds and locks to app://local", async () => {
    for (const overrideUrl of [
      "https://canary.invalid",
      "file:///tmp/canary.html",
      "http://localhost:3000",
    ]) {
      const harness = await loadMainWithMockElectron(overrideUrl, { isPackaged: true });
      cleanups.push(harness.cleanup);

      expect(harness.loadedUrls).toEqual(["app://local/index.html"]);
      expect(harness.isAppUrl(overrideUrl)).toBe(false);
      expect(harness.isAppUrl("https://canary.invalid/index.html")).toBe(false);
      expect(harness.isAppUrl("app://local/index.html")).toBe(true);
      expect(harness.emitWebContentsCreated(overrideUrl)).toBe(true);
      expect(harness.emitWebContentsCreated("app://local/index.html")).toBe(false);
    }
  });

  it("falls back to app://local/index.html for invalid, non-http(s), and non-loopback dev URLs", async () => {
    for (const invalidUrl of [
      "",
      "not-a-url",
      "file:///tmp/canary.html",
      "javascript:alert(1)",
      "https://canary.invalid",
      "http://localhost.evil.com:3000",
      "http://user:pass@localhost:3000",
    ]) {
      const harness = await loadMainWithMockElectron(invalidUrl, { isPackaged: false });
      cleanups.push(harness.cleanup);

      expect(harness.loadedUrls).toEqual(["app://local/index.html"]);
      expect(harness.isAppUrl("app://local/index.html")).toBe(true);
      if (invalidUrl) {
        expect(harness.isAppUrl(invalidUrl)).toBe(false);
        expect(harness.emitWebContentsCreated(invalidUrl)).toBe(true);
      }
      expect(harness.emitWebContentsCreated("app://local/index.html")).toBe(false);
    }
  });

  it("loads validated IPv4 and IPv6 loopback dev URLs in unpackaged mode", async () => {
    for (const [input, expected] of [
      ["http://127.0.0.1:3000", "http://127.0.0.1:3000/"],
      ["http://[::1]:3000", "http://[::1]:3000/"],
    ]) {
      const harness = await loadMainWithMockElectron(input, { isPackaged: false });
      cleanups.push(harness.cleanup);

      expect(harness.loadedUrls).toEqual([expected]);
      expect(harness.emitWebContentsCreated(expected)).toBe(false);
      expect(harness.emitWebContentsCreated("app://local/index.html")).toBe(true);
    }
  });

  it("blocks untrusted app:// hosts and allows app://local/index.html in prod mode", async () => {
    const harness = await loadMainWithMockElectron(undefined);
    cleanups.push(harness.cleanup);

    expect(harness.loadedUrls).toEqual(["app://local/index.html"]);
    expect(harness.emitWebContentsCreated("app://untrusted.example/index.html")).toBe(true);
    expect(harness.emitWebContentsCreated("app://local/index.html")).toBe(false);
  });

  it("enforces host === 'local' in protocol.handle('app', ...)", async () => {
    const harness = await loadMainWithMockElectron(undefined);
    cleanups.push(harness.cleanup);

    const untrustedRes = await harness.invokeAppProtocol("app://untrusted.example/index.html");
    expect(untrustedRes.status).toBe(403);
    expect(harness.netFetch).not.toHaveBeenCalled();

    const localRes = await harness.invokeAppProtocol("app://local/index.html");
    expect(localRes.status).toBe(200);
    expect(harness.netFetch).toHaveBeenCalledTimes(1);
  });
});
