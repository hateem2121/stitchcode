# AGENTS.md — RUN STITCHCODE

Guidance for contributors and coding agents working in this repository.

## Environment

- **Node.js**: Pinned to Node 26 in `.nvmrc` (`engines.node >= 22.12`).
- **Install dependencies**: Use `npm ci` to install exact versions from `package-lock.json`.

## Local Verification Commands

Run these checks locally before pushing changes:

```bash
# Lint (ESLint across src/, electron/**/*.{js,cjs}, *.config.js, scripts/**/*.mjs, and scripts/sw.template.js)
npm run lint

# Typecheck (web app + Electron main process)
npm run typecheck

# Unit & integration tests
npm run test:run

# Unit & integration tests with coverage (matches CI)
npm run test:coverage

# Production dependency vulnerability audit (matches CI)
npm audit --omit=dev --audit-level=moderate

# Production web build (Vite + tsc)
npm run build

# Playwright E2E tests (offline, CSP & local WASM — serves the built dist/ directory)
npm run test:e2e

# Unpacked Electron packaging + @electron/fuses verification (current host OS)
npm run electron:pack:dir

# Docker image build + nginx.conf validation (matches CI)
docker build -t stitchcode:local .
docker run --rm stitchcode:local nginx -t
```

> **macOS note**: For unsigned local macOS builds, disable automatic code-signing identity discovery (matching CI and release workflows):
> ```bash
> CSC_IDENTITY_AUTO_DISCOVERY=false npm run electron:pack:dir
> ```

## CI Workflow Notes

- `.github/workflows/ci.yml` runs `lint`, `build` (tests with coverage + Vite build), `e2e` (reusing the `dist` artifact uploaded by the Node 26 `build` leg with Playwright Chromium cached in `~/.cache/ms-playwright`), `npm-audit` (production dependency vulnerability gate), `osv` (full-lockfile OSV-Scanner reusable workflow), and `docker-build` (two-stage `Dockerfile` build + `nginx -t` check) on every pull request and push to `main`.
- Concurrency in `ci.yml` cancels superseded runs only on `pull_request` events so in-progress `main` runs are not cancelled mid-flight.
- The `changes` path-detection job runs only on `pull_request` events. The multi-OS unpacked Electron packaging matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`) runs directly on pushes to `main` and `workflow_dispatch` (skipping `changes`), and on pull requests that modify:
  - `electron/**`
  - `package.json`
  - `package-lock.json`
  - `vite.config.ts`
  - `tsconfig.electron.json`
  - `public/icons/**`
  - `.github/workflows/**`
- The `Electron package` gate job (`electron-pack-gate`) always reports a terminal status (allowing `changes` to be skipped on non-PR events and passing when the matrix is skipped on non-packaging PRs, while still failing if `changes` fails on PRs or `electron-pack` fails/cancels) so branch protection rules never hang.
- `npm run electron:pack:dir` executes `electron/afterPack.cjs` to flip `@electron/fuses` on the unpacked binary without building full installers (`.dmg`, `.zip`, `.exe`, `.AppImage`, `.deb`).
- `.github/workflows/pages.yml` triggers via `workflow_run` and deploys only after `CI` succeeds on a `push` to upstream `main` (checking out `github.event.workflow_run.head_sha` and running a single `build` job followed by `deploy` without duplicating `lint`, `typecheck`, or `test:run`), and also supports manual `workflow_dispatch` (which runs `lint`, `typecheck`, and `test:run` before building and deploying).
