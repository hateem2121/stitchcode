// @vitest-environment node
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it, vi } from "vitest";

interface AppProtocolModule {
  APP_HOST: string;
  isAppUrl: (url: string, devUrl?: string) => boolean;
  resolveAppProtocolPath: (
    requestUrl: string,
    distRoot: string,
  ) =>
    | { ok: true; filePath: string; fileUrl: string }
    | { ok: false; status: 400 | 403; message: string };
  createAppProtocolHandler: (
    distRoot: string,
    fetchFile: (fileUrl: string) => Promise<Response> | Response,
  ) => (request: { url: string }) => Promise<Response> | Response;
}

const require = createRequire(import.meta.url);
const appProtocol = require("../../electron/appProtocol.cjs") as AppProtocolModule;
const { isAppUrl, resolveAppProtocolPath, createAppProtocolHandler } = appProtocol;

const DIST_ROOT = path.resolve(process.cwd(), "dist");

describe("isAppUrl", () => {
  it("allows valid app://local URLs", () => {
    expect(isAppUrl("app://local/")).toBe(true);
    expect(isAppUrl("app://local/index.html")).toBe(true);
    expect(isAppUrl("app://local/assets/app.js")).toBe(true);
    expect(isAppUrl("app://local")).toBe(true);
  });

  it("rejects non-local hosts, other schemes, and malformed URLs", () => {
    expect(isAppUrl("app://evil/index.html")).toBe(false);
    expect(isAppUrl("app://local.evil.com/index.html")).toBe(false);
    expect(isAppUrl("app://local:8080/index.html")).toBe(false);
    expect(isAppUrl("https://local/index.html")).toBe(false);
    expect(isAppUrl("file:///etc/passwd")).toBe(false);
    expect(isAppUrl("not a url")).toBe(false);
    expect(isAppUrl("")).toBe(false);
  });

  it("honors DEV_URL when provided", () => {
    expect(isAppUrl("http://localhost:3000/studio", "http://localhost:3000")).toBe(true);
    expect(isAppUrl("app://local/index.html", "http://localhost:3000")).toBe(false);
  });
});

describe("resolveAppProtocolPath & createAppProtocolHandler", () => {
  it("serves index.html for app://local/ and app://local", async () => {
    const fetchFile = vi.fn(async () => new Response("ok", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    const expectedUrl = pathToFileURL(path.resolve(DIST_ROOT, "index.html")).toString();

    const resSlash = await handler({ url: "app://local/" });
    expect(resSlash.status).toBe(200);
    expect(fetchFile).toHaveBeenLastCalledWith(expectedUrl);

    const resBare = await handler({ url: "app://local" });
    expect(resBare.status).toBe(200);
    expect(fetchFile).toHaveBeenLastCalledWith(expectedUrl);
  });

  it("serves nested Vite assets under dist/assets/", async () => {
    const fetchFile = vi.fn(async () => new Response("js", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    const res = await handler({ url: "app://local/assets/index-abc123.js" });
    expect(res.status).toBe(200);
    expect(fetchFile).toHaveBeenCalledWith(
      pathToFileURL(path.resolve(DIST_ROOT, "assets/index-abc123.js")).toString(),
    );
  });

  it("blocks percent-encoded slash traversal (..%2f)", async () => {
    const fetchFile = vi.fn(async () => new Response("leaked", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    for (const url of [
      "app://local/..%2fpackage.json",
      "app://local/..%2Fpackage.json",
      "app://local/assets/..%2f..%2fpackage.json",
      "app://local/..%2f..%2frun%2felectron-app-protocol-path-traversal%2fcanary.txt",
    ]) {
      const res = await handler({ url });
      expect(res.status).toBe(403);
    }

    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("blocks Windows backslash traversal (..%5c) and null bytes with 400", async () => {
    const fetchFile = vi.fn(async () => new Response("leaked", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    for (const url of [
      "app://local/..%5cpackage.json",
      "app://local/..%5Cpackage.json",
      "app://local/index.html%00.js",
    ]) {
      const res = await handler({ url });
      expect(res.status).toBe(400);
    }

    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("blocks sibling-prefix escape (../dist-evil/file) and root directory access", () => {
    const sibling = resolveAppProtocolPath(
      "app://local/..%2fdist-evil%2fsecret.txt",
      DIST_ROOT,
    );
    expect(sibling).toEqual({ ok: false, status: 403, message: "Forbidden" });

    const resolvedToRoot = resolveAppProtocolPath("app://local/assets%2f..", DIST_ROOT);
    expect(resolvedToRoot).toEqual({ ok: false, status: 403, message: "Forbidden" });

    const encodedSlash = resolveAppProtocolPath("app://local/%2f", DIST_ROOT);
    expect(encodedSlash).toEqual({ ok: false, status: 403, message: "Forbidden" });
  });

  it("blocks non-local hosts and embedded credentials with 403", async () => {
    const fetchFile = vi.fn(async () => new Response("leaked", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    for (const url of [
      "app://evil/index.html",
      "app://user@local/index.html",
      "app://user:pass@local/index.html",
    ]) {
      const res = await handler({ url });
      expect(res.status).toBe(403);
    }

    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("rejects malformed percent-encoding without throwing URIError", async () => {
    const fetchFile = vi.fn(async () => new Response("leaked", { status: 200 }));
    const handler = createAppProtocolHandler(DIST_ROOT, fetchFile);

    for (const url of ["app://local/%E0%A4%A", "app://local/%", "not-a-valid-url"]) {
      const res = await handler({ url });
      expect(res.status).toBe(400);
    }

    expect(fetchFile).not.toHaveBeenCalled();
  });
});

describe("electron/main.cjs protocol registration", () => {
  it("registers a hardened app:// protocol handler and will-navigate guard", async () => {
    const Module = require("node:module") as {
      _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };

    let registeredHandler: ((request: { url: string }) => Promise<Response> | Response) | null =
      null;
    let willNavigateHandler: ((event: { preventDefault: () => void }, url: string) => void) | null =
      null;
    const netFetchMock = vi.fn(async () => new Response("ok", { status: 200 }));

    const electronMock = {
      app: {
        name: "StitchCode",
        isPackaged: false,
        on: (event: string, listener: (...args: unknown[]) => void) => {
          if (event === "web-contents-created") {
            listener({}, {
              on: (ev: string, cb: (event: { preventDefault: () => void }, url: string) => void) => {
                if (ev === "will-navigate") {
                  willNavigateHandler = cb;
                }
              },
            });
          }
        },
        whenReady: () => Promise.resolve(),
        quit: vi.fn(),
      },
      BrowserWindow: class {
        webContents = { setWindowOpenHandler: vi.fn() };
        loadURL = vi.fn();
        static getAllWindows() {
          return [];
        }
      },
      Menu: {
        buildFromTemplate: vi.fn(),
        setApplicationMenu: vi.fn(),
      },
      net: {
        fetch: netFetchMock,
      },
      protocol: {
        registerSchemesAsPrivileged: vi.fn(),
        handle: (
          scheme: string,
          handler: (request: { url: string }) => Promise<Response> | Response,
        ) => {
          if (scheme === "app") {
            registeredHandler = handler;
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

    const originalLoad = Module._load;
    const mainPath = require.resolve("../../electron/main.cjs");
    delete require.cache[mainPath];

    Module._load = function (request: string, parent: unknown, isMain: boolean) {
      if (request === "electron") {
        return electronMock;
      }
      return originalLoad.call(this, request, parent, isMain);
    };

    try {
      require("../../electron/main.cjs");
      // Flush app.whenReady() microtask
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      Module._load = originalLoad;
      delete require.cache[mainPath];
    }

    expect(registeredHandler).not.toBeNull();
    expect(willNavigateHandler).not.toBeNull();

    // Legitimate root request succeeds
    const rootRes = await registeredHandler!({ url: "app://local/" });
    expect(rootRes.status).toBe(200);
    expect(netFetchMock).toHaveBeenCalledTimes(1);
    expect(netFetchMock).toHaveBeenCalledWith(
      pathToFileURL(path.resolve(DIST_ROOT, "index.html")).toString(),
    );

    netFetchMock.mockClear();

    // Exact traversal check from proof: percent-encoded slash escape must be rejected
    const traversalUrl =
      "app://local/..%2f..%2frun%2felectron-app-protocol-path-traversal%2fcanary.txt";
    const traversalRes = await registeredHandler!({ url: traversalUrl });
    expect(traversalRes.status).toBeGreaterThanOrEqual(400);
    expect(netFetchMock).not.toHaveBeenCalled();

    // Navigation guard blocks non-local app:// host
    const preventEvil = vi.fn();
    willNavigateHandler!({ preventDefault: preventEvil }, "app://evil/index.html");
    expect(preventEvil).toHaveBeenCalledTimes(1);

    const preventLocal = vi.fn();
    willNavigateHandler!({ preventDefault: preventLocal }, "app://local/index.html");
    expect(preventLocal).not.toHaveBeenCalled();
  });
});
