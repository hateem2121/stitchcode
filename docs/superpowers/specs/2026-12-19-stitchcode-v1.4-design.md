# RUN STITCHCODE v1.4 — Design Specification

**Date:** 2026-12-19  
**Target release:** `v1.4.0` (delivered across two sequential milestones)  
**Repository:** `RUN-APPAREL/stitchcode`

---

## 1. Intent & Why

RUN STITCHCODE (`v1.3.0`) already has a strong QR engine (3× sub-module Stitch halftone, per-Reed-Solomon-block inlay gate, substrate previews, encrypted IndexedDB vault, hardened Electron shell). However, a deep code + test audit uncovered a **live P0 bug** that breaks the app's defining promise ("100% offline / zero network calls") on browsers without native `BarcodeDetector`, alongside four subtle `v1.3.0` regressions, unused runtime dependencies, bloated `<rect>`-per-cell SVG output, and a stack that has since fallen behind December 2026 releases.

At the same time, StitchCode sits one step away from serving **RUN APPAREL** and real print/packaging workflows (garment hangtags, care labels, serialized SKUs, GS1 Sunrise 2027) — *without* sacrificing the beginner-friendly simplicity ("even a 5th grader can use it") that makes the studio approachable.

This design covers both in two clean, sequential milestones:
- **Milestone 1 (Foundation, Compact SVG & Dec 2026 Stack):** Fix the offline WASM/CSP bug and all `v1.3.0` regressions, switch SVG rendering to compact `<path>` runs with true transparent finder geometry, trim dead dependencies, upgrade the entire stack to December 2026 stable versions, and add a Playwright offline/CSP smoke suite.
- **Milestone 2 (Print Pro via Progressive Disclosure):** Add a remembered `Studio | Print Pro` toggle that keeps the default studio clean while unlocking **GS1 Digital Link**, **Batch CSV → ZIP**, **CTA Frames**, and **exact-mm Vector PDF export** (plus a **Transparent background** toggle available in both modes).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **True 100% offline decoding everywhere:** Zero outbound requests at runtime across Chrome, Firefox, Safari, Electron (macOS/Windows/Linux), Docker/nginx, GitHub Pages PWA, and offline Vitest runs.
- **Honest scan-safety telemetry:** Decoder unavailability reports `"error"`, never false `"fail"`; Inlay UI displays real per-RS-block budget and clamping feedback from `qrSafety.ts`.
- **Print-shop-grade vector output:** Compact `<path>` SVGs (5–15× fewer DOM/SVG nodes), true hollow transparent finders, and exact-mm vector PDF with optional crop marks & bleed.
- **Latest stable December 2026 stack:** Node 26 LTS, TypeScript 6.0, Vite 8.4 + `@vitejs/plugin-react` 6.3 + `@rolldown/plugin-babel` (fixing a silent React Compiler v1 no-op in `v1.3.0`), Vitest 5.1, Electron 45.8, `electron-builder` 26.18, ESLint 10.17 + `typescript-eslint` 8.76, Tailwind 4.3.5, unified `radix-ui` 1.8.4, `barcode-detector` 3.2.6, Motion 15.0, Lucide 1.94, DOMPurify 3.5, `fflate`, Playwright 1.66, `nginx/nginx-unprivileged:1.31-alpine`, and Node 24-era GitHub Actions (`setup-node@v7`, `upload/download-artifact@v6`, `codeql-action@v4`).
- **2024–2026 standards alignment:** ISO/IEC 18004:2024 & ISO/IEC 15415:2024 print-growth awareness (optional ink-spread / dot-gain compensation in Print Pro), GS1 Digital Link URI Syntax 1.6/1.7 (Sunrise 2027, 0.396 mm X-dimension / 4-module quiet zone), and OWASP 2026 Web Crypto baseline (PBKDF2-SHA256 600k + HKDF + AES-256-GCM — confirmed optimal since W3C Web Crypto still has no native Argon2 in late 2026).
- **Progressive disclosure for Pro Print features:** Casual users land in the exact same simple studio; power/print users flip one `Print Pro` switch to unlock GS1, Batch CSV→ZIP, Frames, and Vector PDF.

### Non-Goals
- **Activating macOS notarization or Windows Authenticode in CI:** Requires external Apple Developer / SignPath credentials not present in the repo. Existing signing hooks and `docs/RELEASE_SIGNING.md` remain ready.
- **TypeScript 7.1 (`tsgo`) dual-compiler setup:** `typescript-eslint` currently caps at TypeScript 6.0 (`<6.1.0`). Stay on clean TypeScript 6.0 rather than maintaining a fragile dual-compiler alias.
- **Multi-page print imposition or arbitrary custom-font PDF embedding:** The vector PDF exporter targets single-code print-ready sheets (with exact mm size, bleed, crop marks, and built-in Latin-1 Helvetica captions), not full DTP layout software.
- **Cloud sync, dynamic/shortened URLs, or analytics:** Strictly forbidden.

### Anti-Goals (failure even if it "works")
- Any runtime request to a CDN (`jsdelivr`, `unpkg`, Google Fonts, etc.) or any CSP violation in DevTools console.
- Cluttering the default `Studio` mode with GS1 jargon, CSV tables, or print-bleed inputs.
- Allowing any CTA frame, transparent background, or logo merge to encroach on the ISO 18004 4-module quiet zone or mutate functional QR patterns.
- Breaking migration of existing `v1.3.0` (or legacy `v1`/`v0`) IndexedDB / localStorage history vaults.

---

## 3. Hard Constraints

1. **Zero network invariant:** Verified by Playwright E2E intercepting every request on built `dist/` (must be 100% same-origin) and by running `npm run test:run` in a network-blocked environment with 0 failures.
2. **Strict CSP parity across all 3 surfaces:** `index.html`, `nginx.conf`, and `electron/main.cjs` must enforce strict CSP without `script-src 'unsafe-inline'` and with `connect-src 'self'` (plus `blob:` in Electron if needed), adding only `'wasm-unsafe-eval'` to `script-src` for local WebAssembly instantiation.
3. **Electron security posture preserved:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox` active, fuses flipped via `electron/afterPack.cjs`, `app://` protocol path-confined to `dist/`.
4. **Offline-first PWA:** Service worker precaches the app shell AND hashed build assets (including `zxing_reader.wasm`) so first-visit offline works reliably, and keeps `N-1` cache generation alive for open tabs.
5. **Version & backwards compatibility:** `StyleState` extensions (transparent background, frame config) must merge cleanly with `DEFAULT_STYLE` when restoring older saved history items.

---

## 4. Approaches Considered & Selection

### Approach 1: Single `Studio | Print Pro` switch + zero-dependency pure-TS vector PDF *(Selected)*
- One persisted `Studio | Print Pro` segmented pill in the studio header (`Studio` by default).
- Transparent background toggle + compact `<path>` SVG available in both modes; `Print Pro` reveals the `GS1` payload tab, `Single | Batch CSV` workspace switch, Frame/Caption controls, and `Save PDF`.
- Pure-TS PDF 1.4 vector writer (~180–250 lines, zero dependencies, exact mm coordinates, crop marks, bleed, Latin-1 Helvetica caption) + `fflate` (~8 KB, zero-dep) for DEFLATE ZIP compression in Batch mode.
- **Why selected:** Keeps default `Studio` spotless for beginners, gives Batch CSV full-width room, avoids ~200 KB+ third-party PDF bloat, and matches StitchCode's zero-bloat philosophy.

### Approach 2: Per-card collapsible `<details>` drawers + lazy-loaded `pdf-lib` *(Rejected)*
- Scattered collapsed drawers in Cards 01, 02, and 03 plus a ~180 KB lazy-loaded `pdf-lib` chunk.
- **Why rejected:** Adds visual noise to every card for casual users, cramps Batch CSV into Card 01, and pulls in a large third-party PDF library for functionality that only needs clean vector geometry and simple captions.

---

## 5. Detailed Design — Milestone 1 (Foundation, Compact SVG & Dec 2026 Stack)

### 5.1 Offline Local WASM Decoder & CSP Fix
- **Bundling (`src/lib/decode.ts`):**
  - Import the bundled WASM binary from `zxing-wasm/reader/zxing_reader.wasm?url` (the official `zxing-wasm` package export matching the version pinned by `barcode-detector`, so Vite emits a content-hashed `.wasm` file in `dist/assets/` that can never drift out of sync with `barcode-detector`).
  - Before instantiating `BarcodeDetector` from `barcode-detector/ponyfill`, call `prepareZXingModule`:
    - In **browser / Electron / built app**: configure `overrides.locateFile` to return the bundled Vite `?url` asset for any `.wasm` path (never hitting jsDelivr).
    - In **Node / Vitest** (where `fetch()` cannot fetch local file paths cleanly in jsdom): inject `overrides.wasmBinary` via `src/test/setup.ts` using `createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm")` + `fs.readFileSync` (keeping `node:fs` completely out of the browser bundle).
- **Error vs. Fail distinction (`src/lib/decode.ts` + `src/components/PreviewPanel.tsx`):**
  - Change `decodeQR` (or add a structured return / let decoder-initialization errors throw while "no QR found" returns `null`) so `PreviewPanel` cleanly separates:
    - `status: "pass"` — decoded string matches `payload`
    - `status: "fail"` — decoder ran and returned `null` or a mismatched string
    - `status: "error"` — decoder unavailable (WASM failed to load/compile or canvas unavailable)
- **CSP Updates:**
  - Add `'wasm-unsafe-eval'` to `script-src` in `index.html`, `nginx.conf`, and `electron/main.cjs`.
  - Keep `connect-src 'self'` (and `blob:` in Electron where required) — zero external hosts allowed.
  - Ensure `nginx.conf` serves `.wasm` with `application/wasm` MIME type (verify nginx default `mime.types` includes `application/wasm` and gzip includes `application/wasm`).

### 5.2 v1.3.0 Regressions & Security Polish
1. **Service worker cache pruning & precaching (`scripts/sw.template.js`, `vite.config.js`):**
   - Fix `pruneCaches()` version regex from `/^\d+\.\d+\.\d+$/` to `/^v?\d+\.\d+\.\d+$/` (matching `"v1.4.0"`), and ensure the current `VERSION` plus the single newest *other* version are kept (fixing the bug where `versions[versions.length - 1]` could equal `VERSION` itself, leaving only 1 cache!).
   - In `vite.config.js`'s `serviceWorkerVersionPlugin()`, inject the emitted `.js`, `.css`, and `.wasm` bundle assets (plus `./`, `./index.html`, `./manifest.webmanifest`) into `sw.js` as `PRECACHE_ASSETS` so `install` precaches the offline decoder and app shell on first load without over-fetching 30+ unused Cyrillic/Greek/Vietnamese font subsets (active Latin fonts still cache on first load via `fetch`).
2. **URL form HTTP warning (`src/components/ContentForms.tsx`):**
   - Change the warning predicate on `forms.url` from `!/^https:\/\//i.test(v)` to `/^http:\/\//i.test(v)` so bare domains (which `normalizeUrl` upgrades to `https://`) no longer trigger a false "Plain HTTP" warning.
3. **Wire RS-block safety gate into UI & HistoryThumb:**
   - Expose `assessInlaySafety(matrix, style.ec, logoN)` and `maxSafeInlayN(matrix, style.ec)` (or compute via `useLogoGrid` returning `{ grid, n, res, warning, inlaySafety, clamped }`).
   - In `StylePanel.tsx`: when `logoMode === "inlay"`, show the real worst-block RS budget % (e.g., *"Uses 52% of weakest error-correction block · safe limit 70%"*) and explicitly note when the slider is capped by the RS-block gate so users understand why dragging past the cap stops growing the logo.
   - In `PreviewPanel.tsx`: replace the flat `area <= INLAY_AREA_SAFE` check in the scan-safety report with `assessInlaySafety(matrix, style.ec, logoN)` (`style.ec === "H" && safety.ok`), displaying `worstBlockPct`.
   - In `App.tsx` (`HistoryThumb`): pass `maxSafeInlayN(m, st.ec)` to `logoRegionModules` when `st.logoMode === "inlay"` so thumbnails match the studio render.
4. **Electron hardening (`electron/main.cjs`):**
   - Explicitly set `sandbox: true` in `BrowserWindow` `webPreferences` (the header comment in `v1.3.0` claimed explicit sandbox, but the property was omitted).
   - Resolve `distRoot = path.resolve(__dirname, '../dist')` and `filePath = path.resolve(distRoot, '.' + p)` inside `protocol.handle('app', ...)`. Reject any request where `filePath !== distRoot && !filePath.startsWith(distRoot + path.sep)` with HTTP 403/404.
5. **Fix silent React Compiler no-op (`vite.config.ts`):**
   - `@vitejs/plugin-react` v6 removed the `babel` plugin option completely, so `v1.3.0`'s `react({ babel: { plugins: [["babel-plugin-react-compiler", {}]] } })` was silently ignored.
   - Rename `vite.config.js` → `vite.config.ts` (typechecked) and wire `@rolldown/plugin-babel` with `babel({ presets: [reactCompilerPreset()] })` alongside `react()`.
6. **Cleanup details:**
   - Change `DEFAULT_FORMS.url` in `src/lib/payloads.ts` from `"https://qrsmith.studio"` to `"https://stitchcode.run"`.
   - Update stale `localStorage` comment on `HISTORY_MAX` in `src/App.tsx`.
   - Refresh `docs/PRODUCTION_CHECKLIST.md` to reflect `barcode-detector`/bundled WASM, IndexedDB vault, build-time `sw.js`, and `v1.4.0`.

### 5.3 Compact `<path>` SVG Renderer & True Transparent Geometry (`src/lib/qr.ts`)
- **Horizontal run-length path merging:**
  - For square QR modules (`dotStyle === "square"`), functional modules, inlay cells, and 3× stitch halftone cells: merge contiguous same-color cells along each row into single horizontal runs `M<x> <y>h<w>v<h>h-<w>z`, emitting at most **two `<path>` elements** (one `fill={fg}`, one `fill={bg}` when non-transparent) instead of thousands of `<rect>` elements.
  - For `dots` and `rounded` styles: group same-color shapes into a single `<path>` (using arc/rounded-rect path commands) or `<g fill="...">` to eliminate per-element `fill` attribute repetition and slash SVG byte size.
  - Keep `shape-rendering="crispEdges"` for square mode and preserve exact visual & decode equivalence (verified by round-trip decode tests).
- **True hollow finder rings (fixing transparent background bug):**
  - Replace the 3-stacked-rects finder (which turned solid black when `bg === "transparent"`) with a **single `fill-rule="evenodd"` `<path>`** for the outer 7×7 square minus the inner 5×5 hole (supporting both `square` and `rounded` corners), plus the inner 3×3 center square.
  - Apply the same even-odd hollow ring geometry in `renderCanvas` (`ctx.fill("evenodd")`) and in the Vector PDF exporter (`f*` even-odd fill operator).
  - When `bg === "transparent"`: omit the background `<rect>` and light-cell fills cleanly. In `stitch` mode on transparent backgrounds, **geometrically clear the center of every light QR data module** (skipping dark halftone sub-cells that fall inside a light module's center clear zone) so dark halftone ink never bleeds into a light QR module center and breaks scannability across SVG, Canvas, and PDF.

### 5.4 Dependency Cleanup & December 2026 Stack Upgrade
- **Remove unused production dependencies:** `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `canvas-confetti`, `@types/canvas-confetti`, `date-fns`. Remove `@dnd-kit` from Vite chunk rules.
- **Consolidate Radix UI:** Replace the 4 legacy granular `@radix-ui/react-dialog`, `@radix-ui/react-select`, `@radix-ui/react-tabs`, `@radix-ui/react-tooltip` packages with the single official unified **`radix-ui`** (`^1.8.4`) package (tree-shakeable imports, zero internal version skew).
- **Upgrade stack to latest stable Dec 2026 versions:**
  - **Runtime / CI / Docker / GitHub Actions:**
    - `.nvmrc` → `26` (Node 26 Active LTS); `package.json` `engines.node` → `">=22.12"` (matches Vitest 5 minimum).
    - `.github/workflows/ci.yml` test matrix → `[24, 26]` (both active/maintenance LTS); `.github/workflows/pages.yml` → `node-version-file: .nvmrc`.
    - Upgrade SHA-pinned GitHub Actions to current Node 24-era majors: `actions/setup-node` → `v7`, `actions/upload-artifact` & `actions/download-artifact` → `v6`, `github/codeql-action` → `v4` (keeping `actions/checkout` `v7` and `google/osv-scanner-action` `v2`).
    - `Dockerfile`: `FROM node:26-alpine AS bake` and `FROM nginx/nginx-unprivileged:1.31-alpine@sha256:<verified-digest>` (migrating off archived `nginxinc/` namespace).
    - `.github/workflows/ci.yml`: remove `continue-on-error: true` from `osv` job (verify zero unresolved vulnerabilities after dependency upgrade; if dev-only `qrcode` flags OSV, replace the equivalence test with pre-recorded golden vectors and remove `qrcode` + `@types/qrcode`).
  - **npm packages:**
    - `react` / `react-dom` `^19.3.1` (already latest), `babel-plugin-react-compiler` `1.0.0` + `@rolldown/plugin-babel` `^0.3.2`.
    - `typescript` → `^6.0.x` (clean `typescript-eslint` compatibility; update `tsconfig.json` / `tsconfig.electron.json` for TS 6 defaults such as explicit `types` if needed).
    - `vite` → `^8.4.x`, `@vitejs/plugin-react` → `^6.3.1`.
    - `vitest` & `@vitest/coverage-v8` → `^5.1.x` (verify Node 26 `localStorage` patch in `src/test/setup.ts`, `clearMocks: true` default, and strict unawaited assertions).
    - `electron` → `^45.8.x`, `electron-builder` → `^26.18.0`, `@electron/fuses` → latest `^2.x`.
    - `eslint` + `@eslint/js` → `^10.17.0`, `typescript-eslint` → `^8.76.0`, `eslint-plugin-react-hooks` → `^7.1.1`.
    - `tailwindcss` / `@tailwindcss/vite` → `^4.3.5`.
    - `barcode-detector` → `^3.2.6`, `motion` → `^15.0.3` (audited: no `drag`/`layout`/`pathLength` usage), `lucide-react` → `^1.94.0` (audited: no removed brand icons; default `aria-hidden="true"`), `dompurify` → `^3.5.1`, `@fontsource/*` → latest.
    - Add devDependency `@playwright/test` (`^1.66.1`) and runtime dependency `fflate` (real DEFLATE compression for SVG/PDF batches — beats store-only `client-zip` for text-heavy vector batches).

### 5.5 Playwright Offline & CSP Smoke Suite
- Add `playwright.config.ts` and `e2e/studio.spec.ts` running against `vite preview` of the built `dist/`.
- Test assertions:
  1. **Zero external network requests:** Intercept every request; fail immediately if any URL origin differs from `http://127.0.0.1:<port>` (catches CDN WASM/font leaks).
  2. **Zero CSP / console / page errors.**
  3. **Live decode pass with native `BarcodeDetector` stubbed out** (`delete window.BarcodeDetector` via `addInitScript`) so Playwright specifically exercises the **local bundled ZXing WASM** path end-to-end and verifies `"It works!"` appears!
  4. **Offline reload:** After initial load + SW activation, set `context.setOffline(true)`, reload, and verify the studio renders and decodes a newly typed QR code.
  5. **Milestone 2 E2E checks:** Toggle `Print Pro`, build a GS1 Digital Link, enable a CTA frame + transparent bg, verify PDF download bytes start with `%PDF-1.4`, and run a 3-row CSV batch verifying a valid ZIP download.
- Wire an E2E job into `.github/workflows/ci.yml` (Chromium with cached Playwright browser).

---

## 6. Detailed Design — Milestone 2 (Print Pro via Progressive Disclosure)

### 6.1 Studio Mode Switch & Workspace Layout
- Add a persisted `studioMode: "studio" | "pro"` preference stored in `localStorage` (`stitchcode:mode`, default `"studio"`).
- Render a compact `Seg` pill (`Studio` | `Print Pro`) in the `Workbench` header next to `"Pick, style, print."`.
- When `studioMode === "studio"`:
  - Only the 7 everyday payload tabs appear in Card 01.
  - Card 02 gains a clean, lightweight **Transparent paper** checkbox/toggle next to Paper colour (useful for everyone — stickers, overlays, shirts).
  - Compact `<path>` SVG and RS-block inlay feedback work automatically.
- When `studioMode === "pro"`:
  - A **`Single | Batch CSV`** workspace switch appears at the top of the Workbench.
  - In **Single** view:
    - Card 01 adds an **8th tab: `GS1`** (GS1 Digital Link / Sunrise 2027).
    - Card 02 reveals a **Frame & caption** section (style + text + placement).
    - Card 03 adds **Save PDF** (exact-mm vector PDF with print-size/crop-marks controls) alongside Save PNG and Save SVG.
  - In **Batch CSV** view:
    - Full-width batch panel replaces Card 01/03 (reusing current Card 02 styling/logo/frame as the shared template, with live specimen preview of row 1).
- **Mode switching & history restore behavior (builder call):**
  - Switching from `Print Pro` back to `Studio` returns to `Single` view and switches active tab from `"gs1"` to `"url"` (preserving `forms.gs1` in state so nothing is lost if toggled back).
  - Restoring a saved `"gs1"` or framed build from History while in `Studio` mode automatically switches to `Print Pro` (with a subtle toast) so every restored control stays visible.

### 6.2 Transparent Background Support (Both Modes)
- Add `transparentBg: boolean` (default `false`) to `StyleState` in `src/lib/style.ts`.
- When `transparentBg === true`:
  - Disable the Paper colour picker visually (keep `style.bg` value preserved for toggling back, and continue using the selected substrate's color for preview contrast calculations).
  - `toRenderOptions` passes `bg = "transparent"` for PNG/SVG/PDF exports.
  - In `PreviewPanel`, the "Dark vs light" and "Right way round" scan checks evaluate `style.fg` against the active **substrate** color (not white) and note *"Transparent export — checked against `<substrate>` preview; test on your real material."*
  - For the self-check decode pass (`decodeQR`), composite the transparent export over the active substrate color on the test canvas so the decoder sees realistic ink-on-substrate contrast.
  - In `PrintSheet`, render on white paper with a subtle checkerboard swatch badge noting transparent background.

### 6.3 GS1 Digital Link Payload Builder (`Print Pro` Tab 8)
- Aligned with **GS1 Digital Link URI Syntax 1.6 / 1.7** and **Sunrise 2027** (retail POS & apparel hangtags, 0.396 mm X-dimension / 4-module quiet zone):
- Add `"gs1"` to `QRType` and `Gs1Form` to `FormState` in `src/lib/payloads.ts`:
  - `domain`: brand resolver domain (e.g., `id.runapparel.com`, defaults to `https://` via `normalizeUrl`; required).
  - `gtin`: GTIN-8, GTIN-12 (UPC), GTIN-13 (EAN), or GTIN-14 (spaces/hyphens stripped, zero-padded to 14 digits in URI path `/01/<14-digit-gtin>`).
  - **Strict GS1 Mod-10 check-digit validation** in `validate()` (catches typos immediately; also provides a helpful hint showing the expected check digit if mismatched).
  - Optional Key Qualifiers (strict GS1 URI path order `22` → `10` → `21`):
    - `cpv` (AI `22`, Consumer Product Variant, optional, 1–20 chars) → `/22/<cpv>`
    - `lot` (AI `10`, batch/lot, 1–20 chars, URL-encoded per GS1 Digital Link spec) → `/10/<lot>`
    - `serial` (AI `21`, serial number, 1–20 chars) → `/21/<serial>`
  - Optional Data Attribute:
    - `expiry` (AI `17`, date input formatted to `YYMMDD`) → `?17=<YYMMDD>`
  - Resulting URI: `https://<domain>/01/<gtin14>[/22/<cpv>][/10/<lot>][/21/<serial>][?17=<YYMMDD>]`.
  - Include a 1-click **"Garment hangtag"** Quick Idea preset when in Print Pro mode.

### 6.4 Call-to-Action Frame, Caption & Print-Growth Compensation (`Print Pro`)
- Add to `StyleState`:
  - `frameStyle: "none" | "bottom" | "top" | "box"` (default `"none"`)
  - `frameText: string` (default `"SCAN ME"`, max 32 chars)
  - `dotGain: number` (`0`–`0.12`, default `0`) — **ISO/IEC 15415:2024 Print Growth** compensation: slightly insets dark square/functional modules by `dotGain / 2` on each side (keeping center alignment exact) to counteract ink spread on porous apparel fabrics (`knit`, `cotton`) or flexo/inkjet print runs. Applied consistently across SVG, Canvas PNG, and Vector PDF (with a helpful tooltip recommending 4–8% for porous cotton/knit).
- **Quiet-zone preservation invariant:**
  - The QR matrix + its full `Math.max(4, style.margin)` quiet zone sit untouched inside the inner region.
  - The frame pill/banner renders strictly **outside** the quiet zone:
    - `"bottom"` / `"top"`: appends a clean solid `fg`-filled bar (with `bg` or white high-contrast bold uppercase text) outside the quiet zone, extending total height cleanly (`viewBox` expands vertically — never shrinking modules or crowding the 4-module border).
    - `"box"`: wraps a crisp rounded border around the entire quiet-zone square with an integrated bottom caption strip.
  - Supported consistently across **SVG**, **Canvas PNG**, **Print Sheet**, and **Vector PDF**, and verified by a round-trip decode test confirming framed codes still scan cleanly. The live `decodeQR` self-check renders the exact framed export so frame scannability is continuously verified.

### 6.5 Zero-Dependency Pure-TS Vector PDF Exporter (`src/lib/pdf.ts`)
- Export `renderPDF(matrix, options, pdfOpts): Uint8Array` generating valid **PDF 1.4**:
  - **Exact physical sizing:** User chooses target print width in mm (presets: `25 mm`, `35 mm`, `50 mm`, `75 mm`, `100 mm`, or custom `20–300 mm`), converted precisely to PDF points (`1 mm = 72 / 25.4 pt`). When a CTA frame makes the artwork taller than wide, width stays exact and height scales proportionally (`pdfWidthMm * (totalH / totalW)`), with optional crop marks + 3 mm bleed placed outside the trim box.
  - **Optional print marks:** Toggleable `cropMarks: boolean` (default `true`) and `bleedMm: number` (default `3 mm` when crop marks enabled).
  - **Vector fidelity:** Draws the exact same merged runs, rounded/dot modules, even-odd hollow finder rings (`f*`), Stitch/Inlay layers, transparent or solid background, and optional CTA frame (using built-in PDF `/Helvetica-Bold` Type 1 font, WinAnsi/Latin-1 sanitized with clear UI note if non-Latin characters are used).
  - **Zero dependencies & fast:** Pure synchronous TypeScript returning a `Uint8Array` (Blob type `application/pdf`).
  - Unit-tested for valid PDF header (`%PDF-1.4`), xref table, EOF marker, exact MediaBox dimensions in pt, and non-empty vector path stream.

### 6.6 Batch CSV → ZIP Generator (`Print Pro`)
- Dedicated `src/lib/batch.ts` + `src/components/BatchPanel.tsx`:
  - **Input:** Drag-and-drop `.csv` / `.tsv` file (up to 5 MB / 500 rows cap for smooth browser memory) OR paste multi-line text / CSV directly. Include a **"Download sample CSV"** button and **"Load 3-row demo"** button.
  - **RFC 4180 CSV parser** (pure TS, handles quoted commas/newlines, auto-detects comma vs tab delimiter, header row toggle).
  - **Column mapping:** Pick the **Payload column** (required), optional **Filename column** (defaults to sanitized row index + excerpt), optional **Caption override column** (when a frame is enabled), and optional **Mode**: Raw URL/Text OR **GS1 template** (maps GTIN / Lot / Serial columns with shared resolver domain).
  - **Format & safety controls:** Export format selector (`SVG`, `PNG`, `PDF`, or `SVG + PNG`), shared style/logo/frame inherited live from Card 02, plus optional **per-row decode self-check** (default ON for ≤ 50 rows, opt-in for larger batches to keep generation fast).
  - **Execution:** Yields to the main thread (`setTimeout(0)` / `requestAnimationFrame` per row) with live progress bar (`12 / 100`), **Cancel** button, per-row pass/error status table (invalid or over-capacity rows are reported clearly without aborting valid rows), sanitized + collision-deduplicated filenames (`-2`, `-3`), cached logo rasterization per `(matrix.size, style)` so large batches stay fast, and final **`manifest.csv`** + QR files zipped via `fflate` into `stitchcode-batch-<date>.zip`.

---

## 7. What's Left to the Builder

- Exact helper function decomposition inside `src/lib/qr.ts`, `src/lib/pdf.ts`, `src/lib/batch.ts`, and `src/components/BatchPanel.tsx`.
- Exact Tailwind classes and Lucide icon picks matching the existing Paper & Ink neo-brutalist design tokens (`IndustrialCard`, `Pill`, `Seg`, `Tele`, `shadow-brutal-sm`).
- Exact pinned Docker SHA-256 digest for `nginx/nginx-unprivileged:1.31-alpine` (resolved cleanly during Milestone 1 build).
- Exact Vitest 5 / Motion 15 / Lucide 1 / TS 6 migration tweaks discovered when running `npm install` + `typecheck` + `lint` + `test:run`.
- Test fixture construction (replacing `qrcode` devDependency with static golden vectors only if OSV flags `qrcode`).
