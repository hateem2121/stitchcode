#!/usr/bin/env node
/**
 * CI guardrail: validates all GitHub Actions `uses:` references across
 * `.github/workflows/` and `.github/actions/`.
 *
 * Enforces:
 *   1. Every third-party action or reusable workflow is pinned to a full
 *      40-character hexadecimal commit SHA (not a mutable tag or branch).
 *   2. No step references a known deprecated Node 20 commit SHA.
 *   3. No step references a known deprecated Node 20 major version in its
 *      inline version comment (e.g. `# v6`).
 *
 * Runs locally with Node.js built-ins only — zero external dependencies and
 * zero network calls.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FULL_SHA_RE = /^[0-9a-f]{40}$/;
const DOCKER_DIGEST_RE = /^docker:\/\/.+@sha256:[0-9a-f]{64}$/;
const YAML_EXT_RE = /\.ya?ml$/i;

/**
 * Known deprecated Node 20 action commit SHAs that must never be reintroduced.
 */
const DEPRECATED_NODE20_SHAS = new Map([
  [
    "10e90e3645eae34f1e60eeb005ba3a3d33f178e8",
    { action: "docker/build-push-action", version: "v6", minNode24: "v7.4.0" },
  ],
  [
    "983d7736d9b0ae728b81ab479565c72886d7745b",
    { action: "actions/configure-pages", version: "v5", minNode24: "v6.0.0" },
  ],
  [
    "7b1f4a764d45c48632c6b24a0339c27f5614fb0b",
    {
      action: "actions/upload-pages-artifact",
      version: "v4",
      minNode24: "v5.0.1",
    },
  ],
  [
    "e8998f949152b193b063cb0ec769d69d929409be",
    {
      action: "actions/attest-build-provenance",
      version: "v2",
      minNode24: "v4.2.2",
    },
  ],
  [
    "3bb12739c298aeb8a4eeaf626c5b8d85266b0e65",
    {
      action: "softprops/action-gh-release",
      version: "v2",
      minNode24: "v3.1.0",
    },
  ],
]);

/**
 * Minimum Node 24 major versions for third-party actions used in this repo.
 * Checked when an inline version comment (e.g. `# v6` or `# v7.4.0`) is present.
 */
const MIN_NODE24_MAJOR = new Map([
  ["actions/checkout", 5],
  ["actions/setup-node", 5],
  ["actions/upload-artifact", 5],
  ["actions/download-artifact", 5],
  ["actions/cache", 5],
  ["actions/configure-pages", 6],
  ["actions/upload-pages-artifact", 5],
  ["actions/deploy-pages", 5],
  ["actions/attest-build-provenance", 4],
  ["docker/setup-buildx-action", 4],
  ["docker/metadata-action", 6],
  ["docker/login-action", 4],
  ["docker/build-push-action", 7],
  ["softprops/action-gh-release", 3],
  ["github/codeql-action", 4],
]);

/**
 * Recursively collects all `.yml` and `.yaml` files under `dir`.
 * @param {string} dir
 * @returns {string[]}
 */
function collectYamlFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectYamlFiles(fullPath));
    } else if (entry.isFile() && YAML_EXT_RE.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

/**
 * Parses a YAML `uses:` value into `{ ref, comment }`, stripping quotes.
 * @param {string} raw
 * @returns {{ value: string, comment: string }}
 */
function parseUsesValue(raw) {
  const trimmed = raw.trim();
  let value = trimmed;
  let comment = "";

  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    const quote = trimmed[0];
    const endQuote = trimmed.indexOf(quote, 1);
    if (endQuote !== -1) {
      value = trimmed.slice(1, endQuote).trim();
      const rest = trimmed.slice(endQuote + 1).trim();
      if (rest.startsWith("#")) {
        comment = rest.slice(1).trim();
      }
      return { value, comment };
    }
  }

  const hashIdx = trimmed.indexOf("#");
  if (hashIdx !== -1) {
    value = trimmed.slice(0, hashIdx).trim();
    comment = trimmed.slice(hashIdx + 1).trim();
  }
  return { value, comment };
}

/**
 * Validates all `uses:` entries in a single YAML file.
 * @param {string} filePath
 * @param {string} rootDir
 * @returns {{ checked: number, errors: string[] }}
 */
export function validateWorkflowFile(filePath, rootDir) {
  const relPath = path.relative(rootDir, filePath);
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);

  const errors = [];
  let checked = 0;
  let blockScalarIndent = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    // Skip blank lines without leaving block scalars
    if (/^\s*$/.test(line)) continue;

    const indent = line.match(/^(\s*)/)[1].length;

    if (blockScalarIndent !== null) {
      if (indent > blockScalarIndent) {
        continue;
      }
      blockScalarIndent = null;
    }

    // Skip full-line comments
    if (/^\s*#/.test(line)) continue;

    // Detect start of a YAML block scalar (`|` or `>`), e.g. `run: |`
    if (/^(\s*)[^#\s][^:]*:\s*[|>][-+]?\d*\s*(?:#.*)?$/.test(line)) {
      blockScalarIndent = indent;
      continue;
    }

    const usesMatch = line.match(/^\s*(?:-\s*)?uses:\s*(.+)$/);
    if (!usesMatch) continue;

    const { value, comment } = parseUsesValue(usesMatch[1]);
    if (!value) continue;

    // Local composite actions (e.g. `./.github/actions/cache-electron`) are allowed
    if (value.startsWith("./") || value.startsWith("../")) {
      continue;
    }

    checked++;

    // Container actions must be pinned by sha256 digest
    if (value.startsWith("docker://")) {
      if (!DOCKER_DIGEST_RE.test(value)) {
        errors.push(
          `${relPath}:${lineNo}: Docker action "${value}" must be pinned to a full @sha256 digest.`,
        );
      }
      continue;
    }

    const atIdx = value.lastIndexOf("@");
    if (atIdx === -1) {
      errors.push(
        `${relPath}:${lineNo}: Action "${value}" is missing a 40-character commit SHA pin.`,
      );
      continue;
    }

    const actionPath = value.slice(0, atIdx);
    const ref = value.slice(atIdx + 1);
    const repoKey = actionPath.split("/").slice(0, 2).join("/");

    if (!FULL_SHA_RE.test(ref)) {
      errors.push(
        `${relPath}:${lineNo}: Action "${actionPath}@${ref}" must be pinned to a full 40-character lowercase commit SHA (found "${ref}").`,
      );
      continue;
    }

    const deprecatedSha = DEPRECATED_NODE20_SHAS.get(ref);
    if (deprecatedSha) {
      errors.push(
        `${relPath}:${lineNo}: Action "${actionPath}@${ref}" is a deprecated Node 20 pin (${deprecatedSha.action} ${deprecatedSha.version}); upgrade to >= ${deprecatedSha.minNode24} (Node 24).`,
      );
      continue;
    }

    const minMajor = MIN_NODE24_MAJOR.get(repoKey);
    if (minMajor !== undefined && comment) {
      const versionMatch = comment.match(/\bv(\d+)(?:\.\d+)*\b/i);
      if (versionMatch) {
        const major = Number.parseInt(versionMatch[1], 10);
        if (major < minMajor) {
          errors.push(
            `${relPath}:${lineNo}: Action "${actionPath}" comment "# ${comment}" indicates deprecated Node 20 major v${major}; minimum Node 24 major is v${minMajor}.`,
          );
        }
      }
    }
  }

  return { checked, errors };
}

/**
 * Scans `.github/workflows/` and `.github/actions/` under `rootDir`.
 * @param {string} rootDir
 * @returns {{ files: string[], checked: number, errors: string[] }}
 */
export function checkActionPins(rootDir) {
  const scanDirs = [
    path.join(rootDir, ".github", "workflows"),
    path.join(rootDir, ".github", "actions"),
  ];

  const files = scanDirs.flatMap((dir) => collectYamlFiles(dir));
  const errors = [];
  let checked = 0;

  if (files.length === 0) {
    errors.push(
      `No workflow or action YAML files found under ${scanDirs.map((d) => path.relative(rootDir, d)).join(" or ")}.`,
    );
    return { files, checked, errors };
  }

  for (const file of files) {
    const result = validateWorkflowFile(file, rootDir);
    checked += result.checked;
    errors.push(...result.errors);
  }

  return { files, checked, errors };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const rootDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  const { files, checked, errors } = checkActionPins(rootDir);

  if (errors.length > 0) {
    console.error("GitHub Actions pin check failed:\n");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    console.error(
      `\nFound ${errors.length} issue(s) across ${files.length} file(s).`,
    );
    process.exit(1);
  }

  console.log(
    `GitHub Actions pin check passed: verified ${checked} third-party pin(s) across ${files.length} file(s).`,
  );
}
