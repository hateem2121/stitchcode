# AGENTS.md

Guidelines for coding agents and contributors working in this repository.

## Local CI & Docker Verification

Run these checks locally before opening or updating a pull request to match `.github/workflows/ci.yml`:

### Node.js checks

The repository targets Node.js 24 (`.nvmrc`) and CI runs tests on Node.js 22 and 24.

```bash
npm ci
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

### Docker image & nginx checks

Validate the two-stage `Dockerfile` build (`npm run build -- --base=./` + unprivileged nginx) and verify `nginx.conf` syntax inside the built container:

```bash
docker build -t stitchcode:local .
docker run --rm stitchcode:local nginx -t
```
