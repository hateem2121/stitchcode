# AGENTS.md — RUN STITCHCODE

Guidance for contributors and coding agents working in this repository.

## Environment

- **Node.js**: Pinned to Node 24 in `.nvmrc` (`engines.node >= 22`).
- **Install dependencies**: Use `npm ci` to install exact versions from `package-lock.json`.

## Local Verification Commands

Run these checks locally before committing or pushing changes (matching `.github/workflows/ci.yml`):

```bash
# Format check (Prettier)
npm run format:check

# Lint (ESLint across src/, electron/**/*.{js,cjs}, *.config.js, and scripts/sw.template.js)
npm run lint

# Typecheck (web app + Electron main process)
npm run typecheck

# Unit & integration tests
npm run test:run

# Unit & integration tests with coverage (matches CI)
npm run test:coverage

# Production web build (Vite + tsc)
npm run build

# Unpacked Electron packaging + @electron/fuses verification (current host OS)
npm run electron:pack:dir

# Docker image build + nginx.conf validation (matches CI)
docker build -t stitchcode:local .
docker run --rm stitchcode:local nginx -t
```

Or run the full web check sequence with a single command (using the portable build `--base=./`):

```bash
make check
```

To auto-format files with Prettier:

```bash
npm run format
```

> **macOS note**: For unsigned local macOS builds, disable automatic code-signing identity discovery (matching CI and release workflows):
>
> ```bash
> CSC_IDENTITY_AUTO_DISCOVERY=false npm run electron:pack:dir
> ```

## Pre-commit Guardrails

- Running `npm install` automatically installs the Husky pre-commit hook (`.husky/pre-commit`) when `.git` is present.
- On `git commit`, `lint-staged` checks staged `*.{ts,tsx,js,cjs}` files with `eslint --max-warnings=0 --no-warn-ignored` and `prettier --check`, and checks staged `*.{json,css,md,html,yml,yaml}` files with `prettier --check`.

## Repository Guardrails

- **Vendored code**: Do not modify or format `src/lib/qrcodegen`. It is kept verbatim and excluded from both ESLint and Prettier.
- **Makefile indentation**: `Makefile` requires real tab characters and is excluded from Prettier.
- **Docker builds**: `Dockerfile` runs `npm ci` inside `node:25-alpine` without `.git` or `git`. Keep the `prepare` script safe when `.git` is absent.

## CI Workflow Notes

- `.github/workflows/ci.yml` runs `lint` (`format:check`, `lint`, `typecheck`), `build` (tests with coverage + Vite build), `osv`, and `docker-build` (two-stage `Dockerfile` build + `nginx -t` check) on every pull request and push to `main`.
- The multi-OS unpacked Electron packaging matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`) runs unconditionally on pushes to `main` and `workflow_dispatch`, and on pull requests that modify:
  - `electron/**`
  - `package.json`
  - `package-lock.json`
  - `vite.config.js`
  - `tsconfig.electron.json`
  - `public/icons/**`
  - `.github/workflows/**`
- The `Electron package` gate job (`electron-pack-gate`) always reports a terminal status (passing when the matrix is skipped on non-packaging PRs) so branch protection rules never hang.
- `npm run electron:pack:dir` executes `electron/afterPack.cjs` to flip `@electron/fuses` on the unpacked binary without building full installers (`.dmg`, `.zip`, `.exe`, `.AppImage`, `.deb`).
