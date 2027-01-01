# ------------------------------------------------------------------
# RUN STITCHCODE — two-step recipe:
#   1. bake the studio (Node)
#   2. serve it fast and small (unprivileged nginx, digest-pinned)
# ------------------------------------------------------------------

# Step 1 — the oven (build-time only; digest-pinned for reproducible builds)
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS bake
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Relative paths so the image works behind any sub-path.
RUN npm run build -- --base=./

# Step 2 — the shop window. nginx-unprivileged runs as UID 101 and listens
# on 8080 — no root process anywhere in the final image.
FROM nginx/nginx-unprivileged:1.31-alpine@sha256:91ef99031c8597c197829080207d8c44cf057ec0f9bbd3b1bfe5824281b4900c
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=bake /app/dist /usr/share/nginx/html
EXPOSE 8080
USER 101
HEALTHCHECK --interval=30s --timeout=3s \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
