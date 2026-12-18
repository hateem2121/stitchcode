# Repository Guidelines

## Local Verification

Before committing changes, run the following checks locally to match CI (`.github/workflows/ci.yml`):

```bash
npm run lint
npm run typecheck
```

- `npm run lint` runs `eslint .` across TypeScript/React source files (`src/`), Electron and Node config files (`electron/**/*.{js,cjs}`, `*.config.js`), and the service worker template (`scripts/sw.template.js`).
- `npm run typecheck` runs `tsc --noEmit` for both the web app (`tsconfig.json`) and Electron files (`tsconfig.electron.json`).

For changes that affect runtime behavior, also run the test suite and production build:

```bash
npm run test:run
npm run build
```
