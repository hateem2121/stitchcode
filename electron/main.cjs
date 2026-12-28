/**
 * StitchCode — Electron main process (hardened per the Electron security
 * checklist, 2026 edition):
 *   · contextIsolation on, nodeIntegration off, sandbox explicit
 *   · setWindowOpenHandler: no child windows; external https links go to
 *     the system browser via shell.openExternal
 *   · will-navigate guard: the renderer can never navigate away from the app
 *   · deny-all permission handler (the studio needs none)
 *   · strict CSP header (no script-src 'unsafe-inline'; the build has no
 *     inline scripts — the meta CSP in index.html is the second layer)
 *   · packaged builds get a minimal menu (no DevTools entry)
 * Fuses (runAsNode/nodeCliInspect off, ASAR integrity) are flipped by
 * electron-builder's `electronFuses` config in package.json.
 */
const { app, BrowserWindow, Menu, nativeTheme, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const { createAppProtocolHandler } = require('./appProtocol.cjs');
const { createIsAppUrl, parseDevUrl } = require('./appUrl.cjs');

/* electron:dev sets this (cross-env) — packaged builds always load app://local */
const DEV_URL =
  app.isPackaged === false ? parseDevUrl(process.env.ELECTRON_RENDERER_URL) : undefined;
const DIST_ROOT = path.resolve(__dirname, '../dist');
const isAppUrl = createIsAppUrl(DEV_URL);

const CSP =
  "default-src 'self'; " +
  "script-src 'self' 'wasm-unsafe-eval' blob:; " +
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; " +
  "font-src 'self' data:; " +
  "connect-src 'self' blob:; " +
  "worker-src 'self' blob:; " +
  "frame-ancestors 'none'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "form-action 'self';";

function minimalMenu() {
  /* macOS needs a basic app menu for copy/paste/quit to behave; no View
     menu means no "Toggle Developer Tools" in packaged builds */
  const isMac = process.platform === 'darwin';
  const template = /** @type {import('electron').MenuItemConstructorOptions[]} */ ([
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'close' },
      ],
    },
  ]);
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
    icon: path.join(__dirname, '../dist/icons/icon-512.png'),
    titleBarStyle: 'hiddenInset',
    backgroundColor: nativeTheme?.shouldUseDarkColors ? '#121316' : '#f0eedf',
  });

  /* No child windows. Only valid external https:// URLs open in the system browser. */
  win.webContents.setWindowOpenHandler((details) => {
    try {
      const parsed = new URL(details.url);
      if (parsed.protocol === 'https:' && parsed.hostname) {
        shell.openExternal(parsed.toString()).catch(() => {});
      }
    } catch {
      /* ignore malformed URLs */
    }
    return { action: 'deny' };
  });

  if (DEV_URL) {
    win.loadURL(DEV_URL);
  } else {
    win.loadURL('app://local/index.html');
  }
}

/* Serve the renderer over a custom privileged protocol instead of file://.
   Vite's split-chunk modulepreloads carry `crossorigin`, which hard-fails on
   file://'s opaque origin and aborts the whole document load (ERR_FAILED).
   An app:// origin also gets proper same-origin semantics for the CSP. */
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
});

app.whenReady().then(() => {
  if (app.isPackaged) minimalMenu();

  /* Allow safe clipboard writes from the trusted local app window only;
     deny camera, mic, geolocation, notifications, clipboard-read, etc. */
  /**
   * @param {string} permission
   * @param {string} originOrUrl
   * @returns {boolean}
   */
  const isAllowedClipboardWrite = (permission, originOrUrl) =>
    permission === 'clipboard-sanitized-write' &&
    typeof originOrUrl === 'string' &&
    isAppUrl(originOrUrl);

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const currentUrl = webContents?.getURL?.() ?? '';
      callback(isAllowedClipboardWrite(permission, currentUrl));
    },
  );
  session.defaultSession.setPermissionCheckHandler?.(
    (webContents, permission, requestingOrigin) => {
      const urlOrOrigin = webContents?.getURL?.() || requestingOrigin || '';
      return isAllowedClipboardWrite(permission, urlOrOrigin);
    },
  );

  protocol.handle(
    'app',
    createAppProtocolHandler(DIST_ROOT, (fileUrl) => net.fetch(fileUrl)),
  );

  /* Enforce strict prod CSP headers on packaged/app:// builds; skip during Vite
     HMR dev (`electron:dev`) so React Refresh & Vite client websocket work cleanly. */
  if (!DEV_URL) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [CSP],
          'X-Content-Type-Options': ['nosniff'],
          'X-Frame-Options': ['DENY'],
          'Referrer-Policy': ['strict-origin-when-cross-origin'],
        },
      });
    });
  }

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
