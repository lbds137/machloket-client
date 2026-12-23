# Machloket client image: Vite static build served by Caddy with the client's CSP and routes.
# Base digests pinned (node:24 matches machloket-server; caddy:2.11-alpine probed 2026-12-20):
# a base bump is a deliberate Dockerfile edit, not a floating tag.
FROM node:24@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Build-time metadata and deployment defaults. Railway auto-injects RAILWAY_GIT_COMMIT_SHA
# on Git-triggered builds when declared via ARG; VER overrides it.
ARG VER=""
ARG RAILWAY_GIT_COMMIT_SHA=""
ARG MACHLOKET_SOURCE_URL=""
ARG MACHLOKET_PUBLIC_ORIGIN=""
ARG MACHLOKET_DEFAULT_INSTANCE_URL=""
ARG MACHLOKET_DEFAULT_INSTANCE_NAME=""
ARG MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION=""
RUN npm run build

FROM caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/dist/caddy-headers.caddy /etc/caddy/headers.caddy
COPY --from=builder /app/dist/caddy-server-pages.caddy /etc/caddy/server-pages.caddy
COPY --from=builder /app/dist/webpage /srv
EXPOSE 8080
