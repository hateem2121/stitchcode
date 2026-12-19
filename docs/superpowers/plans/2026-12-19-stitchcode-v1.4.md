# RUN STITCHCODE v1.4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver RUN STITCHCODE `v1.4.0` across two sequential milestones: (1) fix the P0 offline WASM/CSP decoder break, `v1.3.0` regressions, silent React Compiler no-op, compact `<path>` SVG with true hollow transparent finders, and upgrade the entire stack to December 2026 stable releases; (2) ship `Print Pro` features (GS1 Digital Link 1.6/1.7, Batch CSV→ZIP, CTA frames, ISO/IEC 15415:2024 dot-gain compensation, and pure-TS Vector PDF) behind progressive disclosure plus a Playwright offline/CSP E2E suite.

**Architecture:** Client-side React 19.3 + Vite 8.4 + Electron 45.8 offline-first SPA with zero runtime network calls. Local `zxing_reader.wasm` is bundled via Vite `?url` for browsers/Electron and loaded via `wasmBinary` in Vitest; SVG/Canvas/PDF share a unified compact geometry pipeline (even-odd hollow finders, merged module runs, dot-gain inset, quiet-zone-preserving CTA frames); Print Pro features live behind a persisted `Studio | Print Pro` toggle in `App.tsx`.

**Tech Stack:** Node 26 LTS, TypeScript 6.0, React 19.3 + React Compiler v1 (`@rolldown/plugin-babel`), Vite 8.4, Vitest 5.1, Tailwind CSS 4.3.5, unified `radix-ui` 1.8.4, Motion 15.0, Lucide 1.94, DOMPurify 3.5, `barcode-detector` 3.2.6 + local `zxing-wasm`, `fflate`, Electron 45.8 + `electron-builder` 26.18, ESLint 10.17 + `typescript-eslint` 8.76, Playwright 1.66, `nginx/nginx-unprivileged:1.31-alpine`.

**Spec:** [docs/superpowers/specs/2026-12-19-stitchcode-v1.4-design.md](../specs/2026-12-19-stitchcode-v1.4-design.md)

## Global Constraints

- Canonical repository is `RUN-APPAREL/stitchcode`; zero runtime network calls, zero telemetry, zero CDN fetches.
- Strict CSP in `index.html`, `nginx.conf`, and `electron/main.cjs`: no `script-src 'unsafe-inline'`, `connect-src 'self'` (plus `blob:` in Electron if needed), `'wasm-unsafe-eval'` in `script-src` for local WASM only.
- Node.js `engines.node >= 22.12`, `.nvmrc = 26`, CI matrix `[24, 26]`. TypeScript stays on `^6.0.x` (clean `typescript-eslint` support).
- Existing `v1.3.0` (and legacy `v1`/`v0`) encrypted IndexedDB/localStorage history restores cleanly without data loss.
- Default `Studio` mode keeps the exact approachable 7-tab layout; GS1, Batch CSV, CTA frames, dot-gain, and Vector PDF only surface when `Print Pro` is toggled on (transparent background toggle is available in both modes).
- Every export preserves the ISO/IEC 18004 4-module quiet zone and never mutates functional patterns (finders, separators, alignment, timing, format, version, dark module).

## Review Focus

1. **Transparent background + Stitch mode:** Dark halftone sub-cells must not bleed into light QR data-module centers and break decoding — pinned by round-trip decode test in Task 4.
2. **Legacy v1.3.0 history restore:** Restoring a history item lacking `transparentBg`, `frameStyle`, `dotGain`, or `forms.gs1` must merge cleanly with defaults, and restoring a `gs1` or framed item in `Studio` mode must auto-enable `Print Pro` — pinned by tests in Task 5 & Task 8.
3. **Non-Latin characters in PDF captions:** Built-in PDF 1.4 Type 1 Helvetica only encodes WinAnsi; non-Latin/emoji caption characters must be cleanly sanitized/fallback-rendered without corrupting PDF byte streams — pinned by unit test in Task 6.
4. **Hostile or malformed CSV batch inputs:** Path-traversal filenames (`../../etc/passwd`), duplicate filenames, quoted commas/newlines, and single over-capacity rows must be sanitized/deduplicated and isolated without aborting valid rows — pinned by unit tests in Task 7.
5. **Firefox/Safari/Linux Electron (no native `BarcodeDetector`) + strict CSP + offline reload:** Local bundled `zxing_reader.wasm` must load from same origin, instantiate under `'wasm-unsafe-eval'`, and pass live decode with zero outbound requests — pinned by Playwright E2E test in Task 9.

---

## File Structure

- **Config & Infrastructure (Modify / Create):**
  - `package.json`, `.nvmrc`, `tsconfig.json`, `tsconfig.electron.json`, `vitest.config.ts`
  - `vite.config.ts` (replaces `vite.config.js`), `playwright.config.ts` (new)
  - `index.html`, `nginx.conf`, `Dockerfile`, `scripts/sw.template.js`
  - `electron/main.cjs`
  - `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `.github/workflows/release.yml`, `.github/workflows/codeql.yml`
  - `docs/PRODUCTION_CHECKLIST.md`, `CHANGELOG.md`, `README.md`
- **Core Library (`src/lib/`):**
  - `src/lib/decode.ts` — local bundled `zxing_reader.wasm`, `DecodeUnavailableError` distinction
  - `src/lib/qr.ts` — compact `<path>` SVG, even-odd hollow finders, transparent-safe Stitch, dot-gain inset, CTA frames (SVG + Canvas)
  - `src/lib/style.ts` — extended `StyleState` (`transparentBg`, `frameStyle`, `frameText`, `dotGain`, `pdfWidthMm`, `pdfCropMarks`)
  - `src/lib/useLogoGrid.ts` — return `inlaySafety` and `clamped` alongside grid/warning
  - `src/lib/payloads.ts` — `gs1` payload type, Mod-10 check-digit validator, URI 1.6/1.7 builder, default URL fix
  - `src/lib/pdf.ts` (new) — zero-dependency pure-TS vector PDF 1.4 writer
  - `src/lib/batch.ts` (new) — RFC 4180 CSV/TSV parser, batch generator, `fflate` ZIP packager
- **UI Components (`src/`):**
  - `src/App.tsx` — `Studio | Print Pro` switch, `Single | Batch` workspace switch, history auto-mode restore, clamped `HistoryThumb`
  - `src/components/ContentForms.tsx` — HTTP warning fix, `GS1` tab (Print Pro), unified `radix-ui` imports
  - `src/components/StylePanel.tsx` — Transparent toggle (all modes), RS-block inlay budget readout, Frame/Caption + Dot-Gain controls (Print Pro)
  - `src/components/PreviewPanel.tsx` — `DecodeUnavailableError` → `"error"`, RS-block safety row, transparent substrate contrast & decode compositing, `Save PDF` + print-mm/crop controls (Print Pro), unified `radix-ui` imports
  - `src/components/BatchPanel.tsx` (new) — Print Pro Batch CSV→ZIP workspace UI
  - `src/components/ui.tsx` — unified `radix-ui` imports
- **Tests (`src/` & `e2e/`):**
  - `src/test/setup.ts` — offline `wasmBinary` preload for Vitest + Canvas 2D mock updates (`arcTo`, `fillText`, `font`)
  - `src/lib/decode.test.ts`, `src/lib/sw.test.ts` (new), `src/lib/qr.test.ts`, `src/lib/payloads.test.ts`, `src/lib/pdf.test.ts` (new), `src/lib/batch.test.ts` (new), `src/components/ContentForms.test.tsx`, `src/components/PreviewPanel.test.tsx`, `src/components/BatchPanel.test.tsx` (new), `src/App.test.tsx`, `e2e/studio.spec.ts` (new)

---

### Task 1: Dec 2026 Stack Upgrade, Dead Dep Removal, Unified `radix-ui` & React Compiler Wiring

**Files:**
- Modify: `package.json`, `.nvmrc`, `tsconfig.json`, `tsconfig.electron.json`, `Dockerfile`, `eslint.config.js`
- Create: `vite.config.ts` (delete `vite.config.js`)
- Modify: `src/components/PreviewPanel.tsx`, `src/components/ContentForms.tsx`, `src/components/ui.tsx`
- Modify: `.github/workflows/ci.yml`, `.github/workflows/pages.yml`, `.github/workflows/release.yml`, `.github/workflows/codeql.yml`

**Interfaces:**
- Produces: Clean December 2026 dependency lockfile, unified `radix-ui` imports, typechecked `vite.config.ts` actually invoking React Compiler v1 via `@rolldown/plugin-babel` + `reactCompilerPreset()`, updated Node 26 / `nginx/nginx-unprivileged` / GitHub Actions configs.

- [ ] **Step 1: Remove dead deps, migrate Radix to unified `radix-ui`, and upgrade npm packages to Dec 2026 stable**

Update `package.json`:
- Remove `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`, `canvas-confetti`, `@types/canvas-confetti`, `date-fns`, and the 4 `@radix-ui/react-*` packages.
- Add `radix-ui` (`^1.8.4`) and `fflate` (`^0.8.2`) to `dependencies`; add `@rolldown/plugin-babel` (`^0.3.2`) and `@playwright/test` (`^1.66.1`) to `devDependencies`.
- Upgrade `engines.node` to `">=22.12"`, `typescript` (`^6.0.x`), `vite` (`^8.4.x`), `@vitejs/plugin-react` (`^6.3.1`), `vitest` & `@vitest/coverage-v8` (`^5.1.x`), `electron` (`^45.8.x`), `electron-builder` (`^26.18.0`), `eslint` & `@eslint/js` (`^10.17.0`), `typescript-eslint` (`^8.76.0`), `tailwindcss` & `@tailwindcss/vite` (`^4.3.5`), `barcode-detector` (`^3.2.6`), `motion` (`^15.0.3`), `lucide-react` (`^1.94.0`), `dompurify` (`^3.5.1`).
- Run `npm install` (resolving exact latest compatible semver versions from npm).

- [ ] **Step 2: Update Radix UI imports to unified `radix-ui`**

Update imports in:
- `src/components/PreviewPanel.tsx`: `import { Dialog as RadixDialog } from "radix-ui";`
- `src/components/ContentForms.tsx`: `import { Tabs } from "radix-ui";`
- `src/components/ui.tsx`: `import { Select as RadixSelect, Tooltip as RadixTooltip } from "radix-ui";`

- [ ] **Step 3: Convert `vite.config.js` → `vite.config.ts` and fix React Compiler v1 wiring**

Create `vite.config.ts` and remove `vite.config.js`:
- Import `react, { reactCompilerPreset }` from `@vitejs/plugin-react` and `babel` from `@rolldown/plugin-babel`.
- Replace the no-op `react({ babel: ... })` with `react(), babel({ presets: [reactCompilerPreset()] })`.
- Update `advancedChunks` `vendor-ui` regex to `/node_modules[\\/](radix-ui|@radix-ui|lucide-react)[\\/]/` (removing `@dnd-kit`).
- Add `tsconfig.node.json` or include `vite.config.ts` in `typecheck` so invalid Vite plugin options fail `npm run typecheck`.
- Adjust `tsconfig.json` for TypeScript 6.0 defaults (`"types": ["vite/client"]` if TS 6 empty-types default hides Vite `?url` asset types).

- [ ] **Step 4: Update `.nvmrc`, `Dockerfile`, and GitHub Actions workflows**

- `.nvmrc` → `26`.
- `Dockerfile`: `FROM node:26-alpine AS bake` and `FROM nginx/nginx-unprivileged:1.31-alpine@sha256:<resolved-digest>` (migrating off archived `nginxinc/`).
- `.github/workflows/ci.yml`: matrix `node: [24, 26]`, pin latest SHAs for `actions/setup-node` (`v7`), `actions/upload-artifact` (`v6`).
- `.github/workflows/pages.yml`: `node-version-file: .nvmrc`, `actions/setup-node` (`v7`).
- `.github/workflows/release.yml`: `actions/setup-node` (`v7`), `actions/upload-artifact` (`v6`), `actions/download-artifact` (`v6`).
- `.github/workflows/codeql.yml`: `github/codeql-action` (`v4`).

- [ ] **Step 5: Verify typecheck, lint, and production build**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: All three exit 0; `dist/` builds cleanly with React Compiler active (verify `react/compiler-runtime` / `c(` memo cache calls appear in `dist/assets/index-*.js`).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "build(deps): Dec 2026 stack upgrade, unified radix-ui, fix React Compiler wiring"
```

---

### Task 2: Offline Local `zxing_reader.wasm` Bundling, CSP Hardening & Honest Decode Errors

**Files:**
- Modify: `src/lib/decode.ts`
- Modify: `src/test/setup.ts`
- Modify: `src/components/PreviewPanel.tsx:103-132`
- Modify: `index.html:16`, `nginx.conf:29,38`, `electron/main.cjs:22-32`
- Test: `src/lib/decode.test.ts`, `src/lib/decode.roundtrip.test.ts`

**Interfaces:**
- Produces in `src/lib/decode.ts`:
  - `export class DecodeUnavailableError extends Error`
  - `export function configureZXingBinary(binary: ArrayBuffer | null): void` (used by `src/test/setup.ts` in Node/Vitest; resets cached detector promise)
  - `export async function decodeQR(image: ImageData): Promise<string | null>` — returns decoded string on match, `null` when decoder ran and found no QR, throws `DecodeUnavailableError` when WASM/decoder cannot initialize.

- [ ] **Step 1: Write failing tests for offline WASM loading and `DecodeUnavailableError`**

In `src/lib/decode.test.ts`, add tests:
- `decodes a real QR code offline without network access` (calls `decodeQR(matrixToImageData(createMatrix("https://stitchcode.run", "M")))` and asserts `toBe("https://stitchcode.run")`)
- `throws DecodeUnavailableError when the decoder backend fails to initialize` (mocks broken `BarcodeDetector` throwing on `detect` and asserts `rejects.toBeInstanceOf(DecodeUnavailableError)`).

- [ ] **Step 2: Run decode tests to verify current offline failure**

Run: `npx vitest run src/lib/decode.test.ts src/lib/decode.roundtrip.test.ts`
Expected: FAIL offline (`TypeError: fetch failed` trying to hit jsDelivr; `DecodeUnavailableError` not exported).

- [ ] **Step 3: Bundle local `zxing_reader.wasm` in `src/lib/decode.ts` and preload in `src/test/setup.ts`**

- In `src/lib/decode.ts`:
  - Import `zxingReaderWasmUrl` via `import zxingReaderWasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";` (dynamically alongside `barcode-detector/ponyfill` inside `getDetector()` so it stays off the initial critical path).
  - Call `prepareZXingModule({ overrides: wasmBinaryOverride ? { wasmBinary: wasmBinaryOverride } : { locateFile: (path, prefix) => (path.endsWith(".wasm") ? zxingReaderWasmUrl : prefix + path) } })` before `new BarcodeDetector({ formats: ["qr_code"] })`.
  - Wrap detector initialization / `detect()` exceptions into `throw new DecodeUnavailableError(...)` rather than returning `null`.
- In `src/test/setup.ts`:
  - Use `createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm")` + `readFileSync` to pass the local `.wasm` `ArrayBuffer` into `configureZXingBinary(...)` (zero network access in Vitest).
- In `src/components/PreviewPanel.tsx`:
  - Catch `DecodeUnavailableError` (and any unexpected throw) in the decode effect to set `status: "error"`; only set `status: "fail"` when `decodeQR` resolves to `null` or a mismatched string.
- In `index.html`, `nginx.conf`, and `electron/main.cjs`:
  - Add `'wasm-unsafe-eval'` to `script-src` in all three CSPs while keeping `connect-src 'self'` (plus `blob:` in Electron). Add `application/wasm` to `nginx.conf` `gzip_types`.

- [ ] **Step 4: Run full offline test suite and verify `dist/assets/*.wasm` is emitted**

Run: `npm run test:run && npm run build && ls dist/assets/*.wasm`
Expected: ALL unit & roundtrip tests PASS 100% offline with 0 failures; `dist/assets/zxing_reader-*.wasm` exists.

- [ ] **Step 5: Commit**

```bash
git add src/lib/decode.ts src/test/setup.ts src/lib/decode.test.ts src/components/PreviewPanel.tsx index.html nginx.conf electron/main.cjs
git commit -m "fix(decode): bundle local zxing_reader.wasm offline, add wasm-unsafe-eval CSP, distinguish decoder errors"
```

---

### Task 3: v1.3.0 Regressions, Electron Sandbox/Path Guard, SW Cache Fix & RS-Block UI Wiring

**Files:**
- Modify: `scripts/sw.template.js`, `vite.config.ts`
- Modify: `src/components/ContentForms.tsx:211-213`, `src/lib/payloads.ts:58`
- Modify: `src/lib/useLogoGrid.ts`, `src/components/StylePanel.tsx:347-388`, `src/components/PreviewPanel.tsx:218-248`, `src/App.tsx:47-95,657-680,813-831`
- Modify: `electron/main.cjs:79-86,135-140`
- Modify: `.github/workflows/ci.yml:80-96`, `docs/PRODUCTION_CHECKLIST.md`
- Create: `src/lib/swCache.test.ts` (testing SW `selectCachesToDelete` logic)
- Modify: `src/components/ContentForms.test.tsx`, `src/components/PreviewPanel.test.tsx`, `src/lib/useLogoGrid.test.ts`

**Interfaces:**
- Produces in `src/lib/useLogoGrid.ts`:
  - `LogoGridState` extended with `inlaySafety: InlaySafety | null` and `clamped: boolean`.
- Produces in `src/components/StylePanel.tsx` & `src/components/PreviewPanel.tsx`:
  - Both accept optional `inlaySafety?: InlaySafety | null` and `inlayClamped?: boolean`.

- [ ] **Step 1: Write failing tests for the 4 regressions**

- `src/lib/swCache.test.ts`: verify cache pruning keeps `stitchcode-v1.4.0` AND `stitchcode-v1.3.0` while deleting `stitchcode-v1.2.3` (matching `v`-prefixed cache names!).
- `src/components/ContentForms.test.tsx`: assert bare domain `"wikipedia.org/wiki/QR_code"` does NOT render `"Plain HTTP"`, while explicit `"http://example.com"` DOES render `"Plain HTTP"`.
- `src/lib/useLogoGrid.test.ts`: assert inlay mode returns `inlaySafety` (`worstBlockPct`, `ok`) and sets `clamped: true` when requested `scale: 0.9` exceeds `maxSafeInlayN`.
- `src/components/PreviewPanel.test.tsx`: assert inlay mode check row displays the RS-block budget percentage from `inlaySafety` rather than flat area folklore.

- [ ] **Step 2: Run targeted tests to verify failures**

Run: `npx vitest run src/lib/swCache.test.ts src/components/ContentForms.test.tsx src/lib/useLogoGrid.test.ts src/components/PreviewPanel.test.tsx`
Expected: FAIL on all 4 new assertions.

- [ ] **Step 3: Implement the fixes**

- `scripts/sw.template.js` + `vite.config.ts`:
  - Fix `pruneCaches()` regex to `/^v?\d+\.\d+\.\d+$/`, explicitly exclude `VERSION` when picking the previous generation (`versions.filter((v) => v !== VERSION).at(-1)`), and inject `const PRECACHE_ASSETS = __PRECACHE_ASSETS__;` from `vite.config.ts`'s `generateBundle(_, bundle)` containing `./`, `./index.html`, `./manifest.webmanifest`, plus all emitted `.js`, `.css`, and `.wasm` assets (skipping unused `.woff`/`.woff2` subsets).
- `src/components/ContentForms.tsx`: change URL warning check to `/^http:\/\//i.test(forms.url.trim())`.
- `src/lib/payloads.ts`: set `DEFAULT_FORMS.url = "https://stitchcode.run"`.
- `src/lib/useLogoGrid.ts`: compute `unclampedN = logoRegionModules(m.size, scale)`, `safeMax = maxSafeInlayN(m, ec)`, `n = mode === "inlay" ? logoRegionModules(m.size, scale, safeMax) : unclampedN`, `inlaySafety = mode === "inlay" ? assessInlaySafety(m, ec, n) : null`, `clamped = mode === "inlay" && n < unclampedN`.
- `src/components/StylePanel.tsx` & `src/components/PreviewPanel.tsx`: render `inlaySafety.worstBlockPct` (`< 70%` safe limit) and show a clear note when `inlayClamped` is true; clamp `HistoryThumb` in `src/App.tsx` with `maxSafeInlayN(m, st.ec)` and fix the stale `localStorage` comment on `HISTORY_MAX`.
- `electron/main.cjs`: add `sandbox: true` in `webPreferences`; confine `protocol.handle('app', ...)` with `distRoot = path.resolve(__dirname, '../dist')` and `filePath.startsWith(distRoot + path.sep)` returning `new Response("Forbidden", { status: 403 })` on traversal.
- `.github/workflows/ci.yml`: remove `continue-on-error: true` on `osv`. (Check `npm audit` — if `qrcode` devDependency has any advisory, replace `qrcode` live import in `src/lib/qrcodegen.equivalence.test.ts` with static golden version/size/module-hash snapshots and uninstall `qrcode` + `@types/qrcode`.)
- `docs/PRODUCTION_CHECKLIST.md`: update to match bundled `zxing_reader.wasm`, IndexedDB vault, build-time `sw.js`, and `v1.4.0`.

- [ ] **Step 4: Run full verification**

Run: `npm run typecheck && npm run lint && npm run test:run && npm run build`
Expected: PASS; verify generated `dist/sw.js` contains `v1.3.0` (or current version) and `PRECACHE_ASSETS` including `assets/zxing_reader-*.wasm`.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "fix: SW cache pruning & WASM precache, HTTP warning, RS-block UI, Electron sandbox & path guard"
```

---

### Task 4: Compact `<path>` SVG Renderer, Hollow Transparent Finders, Transparent-Safe Stitch & Dot-Gain Inset

**Files:**
- Modify: `src/lib/qr.ts`
- Modify: `src/test/raster.ts` (helper for rasterizing Canvas/SVG to `ImageData` if needed)
- Test: `src/lib/qr.test.ts`, `src/lib/decode.roundtrip.test.ts`

**Interfaces:**
- Modifies in `src/lib/qr.ts`:
  - `QRRenderOptions` adds optional `dotGain?: number` (`0`–`0.12`, default `0`).
  - `renderSVG(m: QRMatrix, o: QRRenderOptions, px?: number): string` emits horizontal run-length merged `<path>` commands for square modules & halftone cells, even-odd hollow finder rings (`fill-rule="evenodd"`), and grouped `<g fill="...">` for `dots`/`rounded`.
  - `renderCanvas(m: QRMatrix, o: QRRenderOptions, px: number): Promise<HTMLCanvasElement>` matches even-odd hollow finders, transparent-safe Stitch clearing, and `dotGain` inset.
  - Export shared geometry helper `export function buildMergedRuns(cols: number, rows: number, isDark: (x: number, y: number) => boolean): Array<{ x: number; y: number; w: number }>` (reused by `src/lib/pdf.ts` in Task 6!).

- [ ] **Step 1: Write failing tests for compact SVG, hollow transparent finders, transparent Stitch, and dot-gain**

In `src/lib/qr.test.ts`:
- `merges square modules and full-bleed stitch halftones into compact <path> elements`: assert a stitched QR SVG has `< 20` `<rect` elements and uses `<path` with `fill-rule="evenodd"`, and total element count is `< 50` (down from thousands!).
- `renders hollow even-odd finder rings on transparent backgrounds`: assert `renderSVG(m, { ...opts, bg: "transparent" })` contains `fill-rule="evenodd"` and does NOT contain `fill="transparent"`.
- `clears light data-module centers in transparent stitch mode`: verify with an all-dark `logoGrid` and `bg: "transparent"` that dark halftone sub-cells overlapping a light data module's center are omitted.
- `applies ISO 15415:2024 dotGain inset to dark square modules`: assert `dotGain: 0.08` insets module width/height by `0.08` modules cleanly.
In `src/lib/decode.roundtrip.test.ts`:
- Add round-trip decode tests verifying `dotGain: 0.08` and transparent-Stitch (composited over light substrate) decode back to the exact payload.

- [ ] **Step 2: Run QR & roundtrip tests to verify failures**

Run: `npx vitest run src/lib/qr.test.ts src/lib/decode.roundtrip.test.ts`
Expected: FAIL on the new assertions.

- [ ] **Step 3: Refactor `src/lib/qr.ts` geometry pipeline**

- Implement `buildMergedRuns(...)` and path builders:
  - Square modules & functional modules: merge contiguous dark cells per row into one `fg` `<path d="...">` (when `dotGain > 0`, inset each cell's `fg` square by `dotGain / 2` per side).
  - Finder patterns: single `<path fill-rule="evenodd" fill="${fg}" d="..."/>` combining outer 7×7 (square or rounded) + inner 5×5 cutout (opposite winding / even-odd) + inner 3×3 center! Same `ctx.fill("evenodd")` path in `renderCanvas`.
  - Stitch Pass 1 (3× halftone): merge horizontal runs per sub-row into `fg` `<path>` and (only when `bg !== "transparent"`) `bg` `<path>`. When `bg === "transparent"`, skip any dark halftone sub-cell whose `(i % res === 1 && j % res === 1)` center sits inside a light non-functional QR module (and when `res === 3`, also trim/inset center clear zone to `0.62` cleanly) so light QR modules stay 100% clear of dark halftone ink.
  - Stitch Pass 2 & `dots`/`rounded`: group into `<g fill="...">` (preserving `<circle` for `dots` compatibility).
  - When `bg === "transparent"`: omit the full-canvas background `<rect>` and omit all light-fill primitives.

- [ ] **Step 4: Run full test suite & typecheck**

Run: `npm run typecheck && npm run test:run`
Expected: ALL tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/qr.ts src/lib/qr.test.ts src/lib/decode.roundtrip.test.ts
git commit -m "perf(qr): compact merged-path SVG, hollow even-odd transparent finders, transparent-safe stitch & dot-gain"
```

---

### Task 5: Extended `StyleState`, GS1 Digital Link 1.6/1.7 Payload Builder & CTA Frame Rendering

**Files:**
- Modify: `src/lib/style.ts`
- Modify: `src/lib/payloads.ts`
- Modify: `src/lib/qr.ts` (add CTA frame rendering to `renderSVG` & `renderCanvas`, plus `frameMetrics`)
- Modify: `src/test/setup.ts` (add `arcTo`, `fillText`, `measureText`, `font`, `textAlign`, `textBaseline` to `mockContext2d`)
- Test: `src/lib/payloads.test.ts`, `src/lib/qr.test.ts`, `src/lib/decode.roundtrip.test.ts`

**Interfaces:**
- Produces in `src/lib/style.ts`:
  - `export type FrameStyle = "none" | "bottom" | "top" | "box";`
  - `StyleState` adds: `transparentBg: boolean`, `frameStyle: FrameStyle`, `frameText: string`, `dotGain: number`, `pdfWidthMm: number`, `pdfCropMarks: boolean`.
  - `DEFAULT_STYLE` provides backwards-compatible defaults (`transparentBg: false`, `frameStyle: "none"`, `frameText: "SCAN ME"`, `dotGain: 0`, `pdfWidthMm: 50`, `pdfCropMarks: true`).
  - `toRenderOptions` maps `transparentBg ? "transparent" : s.bg`, `dotGain`, `frameStyle`, `frameText`.
- Produces in `src/lib/payloads.ts`:
  - `QRType` adds `"gs1"`.
  - `export interface Gs1Form { domain: string; gtin: string; cpv: string; lot: string; serial: string; expiry: string; }`
  - `export function gs1CheckDigit(digitsWithoutCheck: string): number`
  - `export function normalizeGtin14(raw: string): { ok: true; gtin14: string } | { ok: false; reason: string; expectedCheckDigit?: number }`
  - `export function buildGs1DigitalLink(g: Gs1Form): string` (strict URI Syntax 1.6/1.7 order: `https://<domain>/01/<gtin14>[/22/<cpv>][/10/<lot>][/21/<serial>][?17=<YYMMDD>]`).
- Produces in `src/lib/qr.ts`:
  - `QRRenderOptions` adds optional `frameStyle?: FrameStyle`, `frameText?: string`.
  - `export function layoutMetrics(matrixSize: number, margin: number, frameStyle?: FrameStyle): { qrTotal: number; totalW: number; totalH: number; qrOffsetX: number; qrOffsetY: number; barY: number; barH: number; pad: number }` (reused identically by SVG, Canvas, and `src/lib/pdf.ts`!).

- [ ] **Step 1: Write failing unit tests for GS1 Digital Link, legacy StyleState merge, and CTA frames**

- In `src/lib/payloads.test.ts`:
  - Test GTIN-8, GTIN-12 (UPC), GTIN-13 (EAN), and GTIN-14 valid check digits & 14-digit zero-padding.
  - Test invalid check digit returns validation error containing the expected check digit.
  - Test full URI path ordering `/01/<gtin14>/22/<cpv>/10/<lot>/21/<serial>?17=271231` with URL-encoding of special chars in lot/serial.
  - Test `buildPayload("gs1", { ...DEFAULT_FORMS, gs1: ... })` and `validate("gs1", ...)`.
- In `src/lib/qr.test.ts`:
  - Test `layoutMetrics` preserves full `margin` quiet zone on all 4 sides around QR matrix for `bottom`, `top`, and `box` frames.
  - Test `renderSVG` with `frameStyle: "bottom"`, `frameText: "SCAN ME"` expands `viewBox` vertically and escapes special XML chars in `frameText` (`<script>`).
  - Test `DEFAULT_STYLE` spread over a legacy `v1.3.0` style object (missing new keys) produces valid defaults.
- In `src/lib/decode.roundtrip.test.ts`:
  - Verify a `bottom`-framed code with caption `"SCAN ME"` decodes back cleanly (quiet zone untouched).

- [ ] **Step 2: Run tests to verify failures**

Run: `npx vitest run src/lib/payloads.test.ts src/lib/qr.test.ts src/lib/decode.roundtrip.test.ts`
Expected: FAIL on missing GS1/frame exports.

- [ ] **Step 3: Implement `style.ts`, `payloads.ts`, and CTA frame rendering in `qr.ts`**

- Implement GS1 Mod-10 check digit (weights 3,1 from rightmost data digit), 14-digit padding, strict AI ordering (`01` → `22` → `10` → `21` → `?17=`), and validation messages in `src/lib/payloads.ts`.
- Implement `layoutMetrics` + frame drawing in `renderSVG` and `renderCanvas` in `src/lib/qr.ts`:
  - Bar height scales cleanly with QR total (`Math.max(4, Math.round(qrTotal * 0.14))`), high-contrast caption text (`fg` bar with `bg` or `#ffffff`/`#1c1c1a` ink picked via luminance for ≥ 7:1 contrast), all strictly *outside* `qrOffsetX/qrOffsetY + qrTotal`.
  - Escape `frameText` with `esc()` in SVG.

- [ ] **Step 4: Verify tests pass**

Run: `npm run typecheck && npm run test:run`
Expected: ALL tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/style.ts src/lib/payloads.ts src/lib/qr.ts src/test/setup.ts src/lib/payloads.test.ts src/lib/qr.test.ts src/lib/decode.roundtrip.test.ts
git commit -m "feat(core): GS1 Digital Link 1.6/1.7 builder, CTA frame geometry & extended StyleState"
```

---

### Task 6: Pure-TS Zero-Dependency Vector PDF 1.4 Exporter (`src/lib/pdf.ts`)

**Files:**
- Create: `src/lib/pdf.ts`
- Create: `src/lib/pdf.test.ts`

**Interfaces:**
- Consumes: `QRMatrix`, `QRRenderOptions`, `buildMergedRuns`, `layoutMetrics`, `alignmentCenters`, `isFunctional`, `inFinderRegion`, `hexToRgb`, `luminance` from `src/lib/qr.ts`.
- Produces in `src/lib/pdf.ts`:
  - `export interface PDFExportOptions { widthMm: number; cropMarks: boolean; bleedMm?: number; }`
  - `export function sanitizePdfText(text: string): { text: string; hadUnsupportedChars: boolean }` (WinAnsi/Latin-1 safe + PDF string `()`/`\` escaping)
  - `export function renderPDF(m: QRMatrix, o: QRRenderOptions, pdfOpts: PDFExportOptions): Uint8Array`

- [ ] **Step 1: Write failing unit tests in `src/lib/pdf.test.ts`**

- `emits structurally valid PDF 1.4 with exact mm->pt MediaBox`: render 50 mm square code with `cropMarks: false`; decode Latin-1 header `%PDF-1.4`, verify `xref`, `startxref`, `%%EOF`, and `/MediaBox [0 0 141.73 141.73]` (±0.05 pt).
- `adds bleed and crop marks outside the trim box when cropMarks is true`: verify MediaBox expands by `2 * (bleedMm + cropMarkPad)` and stream draws 8 crop-mark line segments.
- `scales height proportionally when a CTA frame is active`: verify MediaBox height > width and contains `BT ... (SCAN ME) Tj ET`.
- `sanitizes non-Latin/emoji characters cleanly without corrupting PDF syntax`: pass `"SCAN 🧵 (100%)"`, assert `hadUnsupportedChars: true`, parentheses escaped (`\(100%\)`), valid byte-accurate xref offsets.
- `supports transparent background, even-odd finder rings (f*), stitch mode, and dotGain`: verify stream contains `f*` operator and omits solid background rect when `bg === "transparent"`.

- [ ] **Step 2: Run PDF tests to verify failure**

Run: `npx vitest run src/lib/pdf.test.ts`
Expected: FAIL (`Cannot find module './pdf'`).

- [ ] **Step 3: Implement `src/lib/pdf.ts`**

- Pure synchronous PDF 1.4 writer with byte-exact `xref` offset table (5 objects: Catalog, Pages, Page with `/MediaBox` & `/TrimBox`, Type 1 `/Helvetica-Bold` font with `/WinAnsiEncoding`, and Content stream).
- Flip Y-axis cleanly (`y_pdf = trimTop - y_mod * ptPerMod`), draw merged square runs (`re`), rounded rects & circles (4-segment cubic Bézier approximation `c` with `k = 0.55228475`), even-odd hollow finder rings (`f*`), Stitch/Inlay layers, dot-gain inset, optional CTA frame + centered Helvetica-Bold text, and 0.25 pt hairline registration crop marks outside the trim box.

- [ ] **Step 4: Run PDF tests & typecheck**

Run: `npm run typecheck && npx vitest run src/lib/pdf.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/pdf.ts src/lib/pdf.test.ts
git commit -m "feat(pdf): zero-dependency pure-TS vector PDF 1.4 exporter with exact mm sizing and crop marks"
```

---

### Task 7: Batch CSV → ZIP Engine (`src/lib/batch.ts`)

**Files:**
- Create: `src/lib/batch.ts`
- Create: `src/lib/batch.test.ts`

**Interfaces:**
- Consumes: `createMatrix`, `renderSVG`, `renderCanvas`, `canvasToBlob`, `logoToGrid`, `logoRegionModules` from `src/lib/qr.ts`, `maxSafeInlayN` from `src/lib/qrSafety.ts`, `renderPDF` from `src/lib/pdf.ts`, `decodeQR` from `src/lib/decode.ts`, `buildGs1DigitalLink`, `normalizeGtin14` from `src/lib/payloads.ts`, `toRenderOptions`, `StyleState` from `src/lib/style.ts`, `zipSync` from `fflate`.
- Produces in `src/lib/batch.ts`:
  - `export const BATCH_MAX_ROWS = 500;`
  - `export interface ParsedTable { headers: string[]; rows: string[][]; delimiter: "," | "\t"; }`
  - `export function parseBatchTable(input: string, hasHeader?: boolean): ParsedTable`
  - `export function sanitizeFilename(raw: string, fallbackIndex: number): string`
  - `export type BatchFormat = "svg" | "png" | "pdf" | "svg+png";`
  - `export interface BatchMapping { mode: "raw" | "gs1"; payloadCol: number; filenameCol: number | null; captionCol: number | null; gs1Domain?: string; gs1GtinCol?: number; gs1LotCol?: number | null; gs1SerialCol?: number | null; }`
  - `export interface BatchRowResult { index: number; filename: string; payload: string; status: "ok" | "error"; decoded?: "pass" | "fail" | "skipped"; error?: string; }`
  - `export async function generateBatchZip(rows: string[][], mapping: BatchMapping, style: StyleState, opts: { format: BatchFormat; verifyDecode: boolean; signal?: AbortSignal; onProgress?: (done: number, total: number) => void }): Promise<{ zip: Uint8Array; results: BatchRowResult[] }>`

- [ ] **Step 1: Write failing unit tests in `src/lib/batch.test.ts`**

- `parses RFC 4180 CSV with quoted commas, escaped quotes, CRLF, and auto-detects TSV`.
- `sanitizes path-traversal, control chars, and deduplicates filename collisions`: `../../etc/passwd` → safe basename; duplicate `"tag"` rows → `tag.svg`, `tag-2.svg`, `tag-3.svg`; formula-leading CSV manifest cells escaped safely.
- `isolates invalid/over-capacity rows without aborting valid rows` and writes `manifest.csv` + valid SVG/PDF files into a readable DEFLATE ZIP (verified with `fflate.unzipSync`).
- `supports GS1 template mode (GTIN-13 -> padded GTIN-14 + lot + serial)` and rejects bad check-digit row with clear per-row error.
- `aborts cleanly when AbortSignal fires mid-batch`.

- [ ] **Step 2: Run batch tests to verify failure**

Run: `npx vitest run src/lib/batch.test.ts`
Expected: FAIL (`Cannot find module './batch'`).

- [ ] **Step 3: Implement `src/lib/batch.ts`**

- Implement RFC 4180 parser, filename sanitizer + collision deduplicator, logo-grid cache keyed by `matrix.size`, yielding `setTimeout(0)` per row, optional `decodeQR`, CSV-safe `manifest.csv`, and `fflate.zipSync` output (DEFLATE level 6 for SVG/PDF/CSV, level 0 STORE for PNGs since PNG is already compressed!).

- [ ] **Step 4: Run batch tests & typecheck**

Run: `npm run typecheck && npx vitest run src/lib/batch.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/batch.ts src/lib/batch.test.ts
git commit -m "feat(batch): offline CSV/TSV to ZIP batch generator with fflate and per-row safety manifest"
```

---

### Task 8: Progressive Disclosure UI (`Studio | Print Pro`, Transparent Toggle, GS1, Frames, Dot-Gain, PDF & BatchPanel)

**Files:**
- Create: `src/components/BatchPanel.tsx`
- Create: `src/components/BatchPanel.test.tsx`
- Modify: `src/App.tsx`, `src/components/ContentForms.tsx`, `src/components/StylePanel.tsx`, `src/components/PreviewPanel.tsx`
- Modify: `src/App.test.tsx`, `src/components/ContentForms.test.tsx`, `src/components/PreviewPanel.test.tsx`

**Interfaces:**
- Consumes: `StyleState` extensions, GS1 payload builders, `renderPDF`, `generateBatchZip`, `parseBatchTable`.
- Produces:
  - Persisted `studioMode: "studio" | "pro"` (`localStorage` key `stitchcode:mode`, default `"studio"`) and `workspace: "single" | "batch"` in `src/App.tsx`.
  - Clean `Studio` default vs `Print Pro` unlocked controls across `ContentForms`, `StylePanel`, `PreviewPanel`, and `BatchPanel`.

- [ ] **Step 1: Write failing UI tests for progressive disclosure and Print Pro flows**

- `src/App.test.tsx`:
  - Default `Studio` mode hides `GS1`, `Batch CSV`, `Frame & caption`, `Dot-gain`, and `Save PDF`.
  - Clicking `Print Pro` reveals `GS1` tab, `Single | Batch CSV` toggle, `Frame & caption`, `Ink spread (dot gain)`, and `Save PDF`; preference persists in `localStorage`.
  - Toggling back to `Studio` while on `GS1` or `Batch` resets cleanly to `Single` + `url` without clearing `forms.gs1`.
  - Restoring a saved `gs1` or framed build from history while in `Studio` mode switches to `Print Pro`.
- `src/components/ContentForms.test.tsx`:
  - In `pro` mode, `GS1` tab renders domain/GTIN/lot/serial/expiry fields and "Garment hangtag" Quick Idea; bad GTIN check digit displays expected check digit warning.
- `src/components/PreviewPanel.test.tsx`:
  - Transparent background mode evaluates contrast against active substrate and notes transparent export; `pro` mode renders `Save PDF` button + print width mm & crop-marks controls.
- `src/components/BatchPanel.test.tsx`:
  - Clicking `"Load 3-row demo"` populates 3 valid rows, shows column mapping, and generates a downloadable `.zip` blob cleanly.

- [ ] **Step 2: Run UI tests to verify failures**

Run: `npx vitest run src/App.test.tsx src/components/ContentForms.test.tsx src/components/PreviewPanel.test.tsx src/components/BatchPanel.test.tsx`
Expected: FAIL on new progressive disclosure assertions.

- [ ] **Step 3: Implement UI updates and `BatchPanel.tsx`**

- `src/App.tsx`: add `Studio | Print Pro` `Seg` pill in Workbench header, `Single | Batch CSV` pill when `studioMode === "pro"`, history restore auto-switch to `"pro"` for `gs1`/framed builds, pass `proMode` prop to `ContentForms`, `StylePanel`, `PreviewPanel`, and render `BatchPanel` alongside `StylePanel` when in `Batch` view.
- `src/components/StylePanel.tsx`:
  - Always visible: **Transparent background** toggle next to Paper colour.
  - `proMode` only: **Frame & caption** selector (`None`, `Bottom bar`, `Top bar`, `Box`) + caption input (with Latin-1 PDF hint if non-Latin characters entered), and **Ink spread (dot gain)** slider (`0–12%`, noting ISO/IEC 15415:2024 & porous knit/cotton guidance).
- `src/components/ContentForms.tsx`: add 8th `GS1` tab (only when `proMode`) + `"Garment hangtag"` quick idea + live check-digit validation note.
- `src/components/PreviewPanel.tsx`:
  - Transparent export handling: contrast check vs active substrate, decode canvas composited over active substrate, PrintSheet badge for transparent bg.
  - `proMode` only: **Save PDF** button + compact print-width mm presets (`25 / 35 / 50 / 75 / 100 mm` + custom) and `Crop marks + 3 mm bleed` toggle.
- `src/components/BatchPanel.tsx`: file dropzone + paste textarea + `"Load 3-row demo"` + `"Download sample CSV"`, column mapping (Raw vs GS1), format selector (`SVG`, `PNG`, `PDF`, `SVG + PNG`), decode verification toggle, progress bar + Cancel button, per-row result table, Download ZIP button.

- [ ] **Step 4: Run full unit/component test suite, lint, typecheck, and build**

Run: `npm run typecheck && npm run lint && npm run test:run && npm run build`
Expected: ALL pass with zero errors.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/components/ContentForms.tsx src/components/StylePanel.tsx src/components/PreviewPanel.tsx src/components/BatchPanel.tsx src/App.test.tsx src/components/ContentForms.test.tsx src/components/PreviewPanel.test.tsx src/components/BatchPanel.test.tsx
git commit -m "feat(ui): progressive-disclosure Print Pro mode, transparent bg, GS1 tab, frames, PDF & Batch CSV workspace"
```

---

### Task 9: Playwright Offline & CSP E2E Suite, CI Integration & `v1.4.0` Release Prep

**Files:**
- Create: `playwright.config.ts`
- Create: `e2e/studio.spec.ts`
- Modify: `.github/workflows/ci.yml`, `package.json`, `CHANGELOG.md`, `README.md`

**Interfaces:**
- Produces: `npm run test:e2e` running Chromium against built `dist/` (`vite preview`), wired into `.github/workflows/ci.yml`; version bumped to `1.4.0`.

- [ ] **Step 1: Add `playwright.config.ts` and `e2e/studio.spec.ts`**

Configure Playwright against `npm run preview -- --port 4173 --strictPort` serving `dist/`:
1. **Zero outbound requests & zero CSP/console errors:** Attach `page.on("request")` and `page.on("console")` / `page.on("pageerror")` — fail on any non-localhost origin or CSP error.
2. **Local bundled ZXing WASM decode test:** Inject `addInitScript(() => { delete (window as any).BarcodeDetector; })` so Chromium MUST use local `zxing_reader.wasm`; assert `"It works!"` appears in the scan check panel!
3. **Offline SW reload:** Wait for `navigator.serviceWorker.ready`, toggle `context.setOffline(true)`, reload page, type a new URL, and verify `"It works!"` still passes completely offline.
4. **Print Pro end-to-end:** Toggle `Print Pro`, verify `GS1` tab builds valid Digital Link, enable transparent bg + bottom frame, trigger `Save PDF` and assert downloaded bytes begin with `%PDF-1.4`, switch to `Batch CSV`, load 3-row demo, generate ZIP and assert valid PK zip header (`0x50 0x4B`).

- [ ] **Step 2: Run Playwright E2E suite locally**

Run: `npm run build && npm run test:e2e`
Expected: ALL E2E specs PASS.

- [ ] **Step 3: Wire E2E job into CI, bump version to `1.4.0`, and update `CHANGELOG.md` & `README.md`**

- Add `e2e` job to `.github/workflows/ci.yml` (installs Playwright Chromium, builds `dist/`, runs `npm run test:e2e`).
- Add `"test:e2e": "playwright test"` to `package.json` and bump `"version": "1.4.0"`.
- Document all `v1.4.0` fixes, stack upgrades, and `Print Pro` features honestly in `CHANGELOG.md` and `README.md`.

- [ ] **Step 4: Run complete end-to-end verification**

Run: `npm run typecheck && npm run lint && npm run test:run && npm run build && npm run test:e2e`
Expected: 100% PASS across typecheck, lint, unit/component/roundtrip tests (offline), production Vite build, and Playwright E2E.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test(e2e): add Playwright offline/CSP/WASM smoke suite and finalize v1.4.0 release"
```
