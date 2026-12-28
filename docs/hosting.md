# Hosting Machloket

Machloket builds to a static Vite site (`dist/webpage/`) and supports two hosting paths:

1. **Container (Docker / Railway):** build the root `Dockerfile`, which compiles `dist/webpage/` and serves it from Caddy (`Caddyfile`) with the client's security headers, cache policies, client-route rewrites, and `/healthz` endpoint (HTTP 200 `ok`, `Cache-Control: no-store`, listening on `:$PORT`, default `8080`). For Railway-specific service settings, `/rules` and `/privacy` proxy behavior, `scripts/hosting-smoke.mjs`, and post-deploy verification, see [docs/ops/railway-hosting.md](./ops/railway-hosting.md).
2. **Static hosts (e.g. Cloudflare Pages via `wrangler.json`):** run `npm run build` and serve `./dist/webpage/`. The build emits `_headers` and `_redirects` inside `dist/webpage/`.

## Build-time configuration

All settings are read during `npm run build` (or passed as Docker `--build-arg` / container service variables; changing any variable requires a rebuild):

- `VER` (or Railway's auto-injected `RAILWAY_GIT_COMMIT_SHA`): build revision embedded in `/getupdates`, `service.js`, stylesheet cache-busting, and the AGPL source link. Falls back to `git rev-parse HEAD`, then `"dev"`.
- `MACHLOKET_SOURCE_URL`: repository URL linked from Settings → Instance Info → Client information (`<repository>/tree/<revision>`). Required by AGPL-3.0 section 13 if you deploy modified code.
- `MACHLOKET_DEFAULT_INSTANCE_URL`: default Spacebar server URL placed first in `/instances.json` (e.g. `https://api.example.com`). Setting it also omits the public "Local server" (`http://{hostname}:3001`) entry and configures the bundled Caddy to proxy `/rules` and `/privacy` to that server's origin. Optional companions:
  - `MACHLOKET_DEFAULT_INSTANCE_NAME` (defaults to the URL's hostname)
  - `MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION`
- `MACHLOKET_PUBLIC_ORIGIN`: public client origin (e.g. `https://chat.example.com`) used to rewrite root-relative `og:image` meta tags to absolute URLs for social link previews.

## Origins and cookie sign-in

If your Spacebar server enables same-site `HttpOnly` cookie sessions, host the client and API on **distinct origins sharing a site** — for example, `https://chat.example.com` (client) and `https://api.example.com` (API + gateway) — and add the client's exact origin to the server's CORS allowlist. Serving the client from the API host disables cookie mode, and two separate public-suffix subdomains (such as two generated `*.up.railway.app` hosts) are different sites and cannot share same-site cookies.

## Instance list configuration

Machloket reads its base instance list from `src/webpage/public/instances.json` (rather than the Spacebar Explorer catalog). Each entry has a `name` and an instance `url`, plus an optional `icon` URL and `description`.

- **Hosted default:** set `MACHLOKET_DEFAULT_INSTANCE_URL` at build time to put your server first in `/instances.json` and drop the public LAN entry. If `docs/local/instances.json` is also present, `MACHLOKET_DEFAULT_INSTANCE_URL` takes precedence over it.
- **Local development override:** if a git-ignored `docs/local/instances.json` file exists (same format), the build and dev server prepend its entries ahead of the public list (after `MACHLOKET_DEFAULT_INSTANCE_URL`, if set).
- **Scheme matching and `{hostname}`:** new logins default to the first entry whose scheme matches the page's (`https` pages cannot call `http` instances), else the first usable entry. List one entry per scheme if you serve the client over both `https` and `http`. In a `url`, `{hostname}` is replaced with the host serving the client (for example, `http://{hostname}:3001` reaches an instance on the same machine over a LAN).

## Static-host assumptions and rewrites

If you serve `./dist/webpage/` on a static host other than the bundled `Caddyfile`:

- Serve `404.html` with HTTP 404 for unknown paths (do **not** fall back missing `/assets/*` files to HTML).
- Serve `index.html` for directories and `<path>.html` for extensionless page URLs (e.g. `/app` → `/app.html`).
- Rewrite (HTTP 200, not redirect):
  - `/channels` and `/channels/*` → `/app.html`
  - `/invite/*` → `/invite.html`
  - `/template/*` → `/template.html`
- Send the security headers emitted in `dist/webpage/_headers` (`Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`) on every response, plus `Strict-Transport-Security: max-age=31536000` over HTTPS (matching the bundled `Caddyfile`).
- Do not cache `/getupdates` or `/files.json` (`Cache-Control: no-store`) — the bundled `Caddyfile` also serves `/healthz` with `no-store`; revalidate HTML pages, `/service.js`, `/instances.json`, and `/manifest.json` (`Cache-Control: no-cache`); cache content-hashed `/assets/*` long-term (`public, max-age=31536000, immutable`).
