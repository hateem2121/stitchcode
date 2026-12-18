const path = require('path');
const { pathToFileURL } = require('node:url');

const APP_HOST = 'local';

/**
 * Checks whether a URL belongs to the StitchCode renderer origin.
 *
 * @param {string} url
 * @param {string | undefined} [devUrl]
 * @returns {boolean}
 */
function isAppUrl(url, devUrl) {
  if (devUrl) return url.startsWith(devUrl);
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'app:' && parsed.host === APP_HOST;
}

/**
 * Resolves and validates an `app://local/...` request URL against the
 * canonical `dist/` root directory.
 *
 * @param {string} requestUrl
 * @param {string} distRoot
 * @returns {
 *   | { ok: true; filePath: string; fileUrl: string }
 *   | { ok: false; status: 400 | 403; message: string }
 * }
 */
function resolveAppProtocolPath(requestUrl, distRoot) {
  const canonicalRoot = path.resolve(distRoot);

  let url;
  try {
    url = new URL(requestUrl);
  } catch {
    return { ok: false, status: 400, message: 'Bad Request' };
  }

  if (url.protocol !== 'app:' || url.host !== APP_HOST) {
    return { ok: false, status: 403, message: 'Forbidden' };
  }

  const rawPathname = url.pathname === '/' || url.pathname === '' ? '/index.html' : url.pathname;

  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return { ok: false, status: 400, message: 'Bad Request' };
  }

  if (decodedPathname.includes('\0') || decodedPathname.includes('\\')) {
    return { ok: false, status: 400, message: 'Bad Request' };
  }

  const relativeInput = decodedPathname.startsWith('/') ? `.${decodedPathname}` : decodedPathname;
  const resolved = path.resolve(canonicalRoot, relativeInput);
  const rel = path.relative(canonicalRoot, resolved);
  const rootPrefix = canonicalRoot.endsWith(path.sep)
    ? canonicalRoot
    : `${canonicalRoot}${path.sep}`;

  if (
    !rel ||
    rel.startsWith('..') ||
    path.isAbsolute(rel) ||
    !resolved.startsWith(rootPrefix)
  ) {
    return { ok: false, status: 403, message: 'Forbidden' };
  }

  return {
    ok: true,
    filePath: resolved,
    fileUrl: pathToFileURL(resolved).toString(),
  };
}

/**
 * Creates a handler suitable for `protocol.handle('app', ...)`.
 *
 * @param {string} distRoot
 * @param {(fileUrl: string) => Promise<Response> | Response} fetchFile
 * @returns {(request: { url: string }) => Promise<Response> | Response}
 */
function createAppProtocolHandler(distRoot, fetchFile) {
  const canonicalRoot = path.resolve(distRoot);

  return (request) => {
    const result = resolveAppProtocolPath(request.url, canonicalRoot);
    if (!result.ok) {
      return new Response(result.message, { status: result.status });
    }
    return fetchFile(result.fileUrl);
  };
}

module.exports = {
  APP_HOST,
  isAppUrl,
  resolveAppProtocolPath,
  createAppProtocolHandler,
};
