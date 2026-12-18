# AGENTS.md

Instructions for coding agents and contributors working in this repository.

## Local CI Parity Checks

Before committing or pushing changes, run the same checks enforced by `.github/workflows/ci.yml`:

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:run
npm run build
```

Or run the full sequence with a single command (using the portable build `--base=./`):

```bash
make check
```

To auto-format files with Prettier:

```bash
npm run format
```

To run tests with coverage (matching the CI `build` job):

```bash
npm run test:coverage
```

## Pre-commit Guardrails

- Running `npm install` automatically installs the Husky pre-commit hook (`.husky/pre-commit`) when `.git` is present.
- On `git commit`, `lint-staged` checks staged `*.{ts,tsx,js,cjs}` files with `eslint --max-warnings=0 --no-warn-ignored` and `prettier --check`, and checks staged `*.{json,css,md,html,yml,yaml}` files with `prettier --check`.

## Repository Guardrails

- **Vendored code**: Do not modify or format `src/lib/qrcodegen`. It is kept verbatim and excluded from both ESLint and Prettier.
- **Makefile indentation**: `Makefile` requires real tab characters and is excluded from Prettier.
- **Docker builds**: `Dockerfile` runs `npm ci` inside `node:24-alpine` without `.git` or `git`. Keep the `prepare` script safe when `.git` is absent.
