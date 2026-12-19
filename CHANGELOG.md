# Changelog

All notable changes to **StitchCode QR Studio** are written down in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Plain words:** "Added" means new things, "Fixed" means repairs,
> "Changed" means things that work differently now, and "Security" means
> safety repairs.

## [1.4.0] — 2026-12-19

True offline-first decoding, compact vector output, and a progressive-disclosure **Print Pro** workspace for apparel, packaging, and press-ready production.

### Fixed — offline decoding, SVG geometry & v1.3.0 regressions
- **100% offline ZXing WASM decoding:** `zxing_reader.wasm` is now bundled locally in `dist/assets/` and precached by the service worker instead of fetching from jsDelivr CDN at runtime; `decodeImageData()` now throws `DecodeUnavailableError` when no decoder backend is available instead of falsely reporting a scan failure
- **Service-worker cache pruning & offline reload:** `pruneCaches()` now matches `v`-prefixed versions (`/^v?\d+\.\d+\.\d+$/`) and compares semver numerically; `fetch` matches precached assets with `{ ignoreVary: true }` so `Vary: Origin` headers on `<script type="module" crossorigin>` and `@font-face` never break offline reloads, while precaching the app shell, JS, CSS, Latin `.woff2` fonts, and local WASM binary
- **True hollow finders & transparent-safe Stitch:** transparent exports now draw hollow finder rings with `evenodd` fill rules instead of painting solid dark squares, punch exact geometric quiet centers for light modules in transparent Stitch mode, and skip base dark modules inside active logo areas
- **False HTTP warning & URL default:** bare domains like `example.com` no longer trigger the "Plain HTTP" warning (only explicit `http://` does); default URL updated to `https://stitchcode.run`
- **Active React Compiler v1:** wired `@rolldown/plugin-babel` with `reactCompilerPreset()` for Vite 8 + `@vitejs/plugin-react` 6 so React Compiler memoization actually runs in production builds (previously a silent no-op)
- **RS-block safety UI wiring:** `useLogoGrid` now exposes `inlaySafety` and `clamped` so StylePanel, PreviewPanel, and History thumbnails surface live weakest Reed-Solomon block budget percentages and auto-clamping feedback

### Added
- **Progressive-disclosure `Studio | Print Pro` toggle** (persisted in `localStorage` under `stitchcode:mode`, defaulting to clean `Studio`; auto-activates `Print Pro` when restoring a saved GS1, framed, or dot-gain build from history)
- **Transparent paper toggle** (available in Studio & Print Pro) with substrate-aware contrast checks
- **Compact merged `<path>` SVG output:** contiguous dark module runs merge into minimal SVG `<path>` elements, cutting stitched SVGs from ~5,000 `<rect>` nodes down to under 20 paths for fast Illustrator / Figma / Inkscape editing
- **GS1 Digital Link 1.6/1.7 (Print Pro):** 8th payload tab with GS1 check-digit validation, GTIN-8/12/13/14 normalization, canonical `/01/<GTIN-14>/22/<CPV>/10/<LOT>/21/<SERIAL>?17=<YYMMDD>` URI builder, and one-tap `"Garment hangtag"` starter
- **CTA Frames & Captions (Print Pro):** `None | Bottom | Top | Box` call-to-action strips placed strictly outside the 4-module quiet zone so scan reliability is untouched
- **ISO/IEC 15415:2024 Dot-Gain compensation (Print Pro):** `0–12%` dark-module inset for screen printing, knitwear, cotton, and flexo ink spread, verified by round-trip decode tests
- **Zero-dependency Vector PDF 1.4 exporter (Print Pro):** pure TypeScript `src/lib/pdf.ts` generating exact-millimetre `MediaBox`/`TrimBox`, optional 3 mm bleed + 8 registration crop marks, even-odd hollow finders, merged module paths, and WinAnsi Helvetica-Bold captions
- **Offline Batch CSV/TSV → ZIP engine (Print Pro):** generate up to 500 QR codes (SVG, PNG, PDF, or SVG+PNG) locally with `fflate` DEFLATE ZIP, raw URL or GS1 Digital Link mapping, filename sanitization, logo raster caching, optional decode verification, AbortSignal cancel, and formula-safe `manifest.csv`
- **Playwright E2E smoke suite (`npm run test:e2e`) & CI job:** verifies zero outbound requests, zero CSP/console errors, forced local `zxing_reader.wasm` decoding under strict CSP, offline Service Worker reload + decode, and Print Pro PDF/Batch ZIP output

### Changed
- **Dec 2026 stack refresh:** Node 26 LTS (`node:26-alpine` & `nginx-unprivileged:1.31-alpine` digest-pinned), Vite 8.4, Vitest 5.1, TypeScript 6.0, Electron 45.8, ESLint 10.17, Tailwind CSS 4.3, Motion 15, unified `radix-ui` 1.9, `barcode-detector` 3.2, `dompurify` 3.5, `lucide-react` 1.94, and SHA-pinned GitHub Actions (`checkout@v7`, `setup-node@v7`, `upload-artifact@v6`, `codeql-action@v4`)
- Removed unused runtime dependencies (`@dnd-kit/*`, `canvas-confetti`, `date-fns`) and legacy individual `@radix-ui/react-*` packages

### Security
- Added `'wasm-unsafe-eval'` to CSP `script-src` in `index.html`, `nginx.conf` (plus `application/wasm` gzip), and `electron/main.cjs` so local WebAssembly decoding runs under strict CSP with zero `'unsafe-eval'`
- Hardened Electron `BrowserWindow` with explicit `sandbox: true` and strict `distRoot` path containment in the `app://` custom protocol handler
- CI `osv` job now gates on `npm audit --omit=dev --audit-level=moderate` (0 production vulnerabilities) alongside full lockfile OSV scanning

[1.4.0]: https://github.com/RUN-APPAREL/stitchcode/releases/tag/v1.4.0

## [1.3.0] — 2026-10-17

A production-readiness release: every layer audited, modernized, and re-verified.

### ⚠️ Corrections to earlier claims (errata for 1.2.3)
- "History pruning to last 50 items" — the code pruned to **8**. 1.3.0 keeps 8
  as the documented limit (`HISTORY_MAX`).
- "File upload validation with MIME type and magic number checking" — there was
  no magic-number check. There still isn't (MIME prefix + extension + size only);
  the claim is withdrawn rather than implemented silently.
- "10/10 rating achieved" / "all vulnerabilities remediated" — not supportable
  at the time; see the rewritten SECURITY.md for the honest posture.

### Fixed — core correctness
- Logo stitching no longer silently stops: the rasterizer cache ignored logo
  and matrix changes when slider settings were identical (remove → re-upload a
  different picture never rendered; longer payloads mis-sized the logo region)
- Over-capacity payloads now show a real error in the preview instead of a
  silent blank — capacity is validated against the SELECTED error-correction
  level (it was always checked against level L)
- The "we scanned it for you" decode check can no longer stick on "Scanning…"
  forever when the canvas is unavailable (terminal error state)
- History autosave: pure state updates (no more double-writes under
  StrictMode), logo-aware dedupe (swapping pictures with identical settings
  now saves), quota failures surface with a rescue attempt instead of silence
- Payloads: SMSTO message is raw text (was percent-encoded — scanners showed
  literal %20), multi-line text payloads keep their line breaks, vCard
  EMAIL/URL values are escaped, empty URL: lines omitted, localhost and
  single-label hosts accepted, short phone numbers (911) allowed

### Added
- **Per-Reed-Solomon-block logo safety gate** — inlay regions are measured
  against the worst RS block's actual correction budget (gate: <70%), not the
  unsafe "≤30% area" folklore; proven by round-trip tests that force-erase
  every "safe" region and decode with a real ZXing WASM decoder
- Export scan-safety floors: every export (PNG/SVG/print sheet) carries the
  ISO 4-module quiet zone; new "Print size" check (module mm at 5 cm, the
  distance÷10 rule, 0.4 mm module floor)
- Optional **passphrase protection** for saved history (AES-256-GCM envelope,
  PBKDF2-SHA256 600k + HKDF) with an unlock prompt — see SECURITY.md for what
  each tier does and does not protect
- User-approved PWA updates ("A new version is ready — Update / Later"),
  with build-time service-worker versioning that can no longer drift
- Real decode round-trip tests; QR generation on the vendored Nayuki
  qrcodegen reference implementation (the previous `qrcode` dependency is
  dormant since Aug 2024); decoding via native BarcodeDetector with an
  actively maintained ZXing-WASM fallback (jsQR was frozen in 2021)
- ESLint 10 + strict TS (electron main included), coverage in CI, osv-scanner,
  SHA-pinned GitHub Actions, draft releases with SHA-256 checksums and
  attested build provenance, unprivileged digest-pinned Docker image

### Changed
- React 19.3 + React Compiler v1; Vite 8 (Rolldown); Electron 44;
  Tailwind 4.3 — build ~3× faster
- Saved history moved to IndexedDB (encrypted), lifting the ~5 MB
  localStorage ceiling; legacy plaintext and v1 encrypted stores migrate
  automatically on first open
- Accessibility: real labels on every field, Radix Tabs/Dialog semantics,
  FAQ headings + aria state, focus trap on the print sheet, AA-contrast
  theme tokens, 24px touch targets
- macOS inlay is forced to EC level H on mode switch (was only on upload)

### Security
- The v1 "encryption" (key derived from public browser fingerprint values) is
  replaced by the layered vault above — it also could not survive a browser
  update without silently wiping saved history
- Complete attribute escaping in the SVG renderer (the finder/inlay/stitch
  paths skipped it) and DOMPurify on the remaining innerHTML sinks
- nginx: security headers now actually apply to HTML and assets (an
  add_header inheritance bug stripped them); CSP drops script-src
  'unsafe-inline'; sw.js/manifest served no-cache (were "immutable" for a year)
- Electron: window-open/navigate/webview guards, deny-all permissions,
  explicit sandbox, packaged menu without DevTools, fuses + ASAR integrity,
  dev server actually wired (electron:dev previously loaded a stale build)
- Vite dev server no longer binds 0.0.0.0

## [1.2.3] — 2026-08-19

### Fixed
- Fixed Electron macOS distribution artifact generation and packaging path in CI/CD release workflow
- Fixed matrix build cancellation by configuring non-blocking fail-fast behavior across platforms
- Corrected `.gitignore` rules syntax and excluded build output directories

### Added
- Multi-format macOS distribution packaging supporting both `.dmg` installer and `.zip` archive

[1.2.3]: https://github.com/RUN-APPAREL/stitchcode/releases/tag/v1.2.3

## [1.2.0] — 2026-08-18

### Added
- Desktop applications for macOS, Windows, and Linux using Electron
- Automated build workflows for GitHub Releases
- Enhanced security audit documentation (10/10 rating achieved)
- DOMPurify integration for additional XSS protection
- Constant-time comparison for decryption operations
- File upload validation with MIME type and magic number checking
- History pruning to last 50 items to prevent storage quota exhaustion
- Comprehensive download guide (GITHUB_DEPLOYMENT_GUIDE.md)

### Changed
- Renamed electron/main.js to electron/main.cjs for ES module compatibility
- Updated DOWNLOAD.md with actual release links and installation instructions
- Enhanced README.md with clearer quick-start options
- Improved error messages for invalid file uploads

### Security
- All security vulnerabilities from SECURITY_AUDIT_2026.md remediated
- Content Security Policy enforced at Electron session level
- SVG output sanitization with entity escaping
- AES-256-GCM encryption for all sensitive data storage
- Protocol whitelisting blocks javascript:, data:, vbscript: URLs
- Email header injection prevention
- Control character sanitization

[1.2.0]: https://github.com/RUN-APPAREL/stitchcode/releases/tag/v1.2.0

## [1.0.0] — 2026-08-17

### Added
- The studio: seven ways to share (Link, Text, Wi-Fi, Card, E-mail, Message, Phone)
  with live validation and friendly field tips.
- **Stitch** logo technique — a picture is dithered into a fine halftone and the
  complete code (dark *and* light dots) is repainted on top, so nothing is ever
  erased and any safety level works, up to a full-bleed 100% "photo QR".
- **Inlay** logo technique — the picture becomes real modules that replace data;
  level H restores what is lost, and functional patterns are never touched.
- Three edge styles: Dithered (Floyd–Steinberg), Screen (Bayer halftone), Crisp (1-bit).
- Picture tone controls: How big, How dark, Brightness, Pop, and Fade (wash).
- A **real decode test** — every preview is scanned back with an offline decoder
  (jsQR, lazy-loaded) so the app can say "It works!" for sure.
- Scan-safety report: clear border, contrast, colour direction, density,
  picture coverage — all checked live while typing.
- Five substrate previews (paper, kraft, knit, cotton, nylon) with a print-shop
  magnifier on hover.
- Crop-marked print proof sheet with a true-size 2 cm minimum check.
- Five light colour themes, saved on the device, plus a surprise-theme shuffle.
- PNG / SVG export, copy-to-clipboard, and native sharing on phones.
- Local-first history with faithful stitched thumbnails (nothing leaves the device).
- Interactive "inside a code" anatomy lesson with clickable hotspots.
- One-tap Quick Ideas, a Surprise-me! button, and a "Fix it for me" rescue.
- Full keyboard support, reduced-motion support, and screen-reader labels.
- Open-source repository files: README, licence, contribution guide, code of
  conduct, security policy, CI, Pages deployment, releases, and Docker images.

### Security
- Functional QR patterns (finders, separators, alignment, timing, format rings,
  version blocks, dark module) are preserved by every merge, so no merge can
  destroy uncorrectable data.
- Zero network calls at runtime — fonts and the decoder are bundled locally.

[1.0.0]: https://github.com/RUN-APPAREL/stitchcode/releases/tag/v1.0.0
