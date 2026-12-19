/**
 * URL validation helpers for the Electron main process.
 *
 * Ensures renderer navigation and custom protocol requests strictly match the
 * configured app origin rather than relying on prefix checks.
 */

const ALLOWED_DEV_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Parse and validate an `ELECTRON_RENDERER_URL` value once at startup.
 * Only `http:` and `https:` loopback URLs without embedded credentials are accepted.
 *
 * @param {string | undefined} devUrl
 * @returns {URL | null}
 */
function parseValidatedDevUrl(devUrl) {
  if (typeof devUrl !== 'string' || devUrl.trim() === '') return null;
  try {
    const parsed = new URL(devUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin === 'null' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      !ALLOWED_DEV_HOSTS.has(parsed.hostname)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Parse and validate an `ELECTRON_RENDERER_URL` value and return its canonical
 * URL string for `BrowserWindow.loadURL`, or `undefined` when invalid.
 *
 * @param {string | undefined} devUrl
 * @returns {string | undefined}
 */
function parseDevUrl(devUrl) {
  const parsed = parseValidatedDevUrl(devUrl);
  return parsed ? parsed.href : undefined;
}

/**
 * Parse and validate an `ELECTRON_RENDERER_URL` value once at startup.
 * Only `http:` and `https:` loopback origins without embedded credentials are accepted.
 *
 * @param {string | undefined} devUrl
 * @returns {string | null}
 */
function parseDevOrigin(devUrl) {
  const parsed = parseValidatedDevUrl(devUrl);
  return parsed ? parsed.origin : null;
}

/**
 * Create an `isAppUrl` predicate bound to the configured `devUrl` (if any).
 *
 * - In development mode (`devUrl` is set), fails closed when `devUrl` is invalid
 *   and otherwise requires an exact origin match with no userinfo credentials.
 * - In production mode (`devUrl` is unset), requires `app://local` with no
 *   userinfo credentials (explicitly checking `protocol` and `host` because
 *   Node returns `"null"` as the origin of non-special schemes like `app:`).
 *
 * @param {string | undefined} devUrl
 * @returns {(url: string) => boolean}
 */
function createIsAppUrl(devUrl) {
  const hasDevUrl = Boolean(devUrl);
  const devOrigin = parseDevOrigin(devUrl);

  return function isAppUrl(url) {
    if (typeof url !== 'string') return false;

    /** @type {URL} */
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }

    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }

    if (hasDevUrl) {
      if (!devOrigin) return false;
      return parsed.origin === devOrigin;
    }

    return parsed.protocol === 'app:' && parsed.host === 'local';
  };
}

/**
 * Validate a navigation target URL for the given `devUrl` (or production mode
 * when `devUrl` is omitted/empty).
 *
 * @param {string} url
 * @param {string | undefined} [devUrl]
 * @returns {boolean}
 */
function isAppUrl(url, devUrl) {
  return createIsAppUrl(devUrl)(url);
}

module.exports = {
  parseDevUrl,
  parseDevOrigin,
  createIsAppUrl,
  isAppUrl,
};
