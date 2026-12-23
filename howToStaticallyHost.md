### How to host Machloket

Machloket is a static Vite site (`dist/webpage/`) that ships ready for two hosting paths:

1. **Container / Railway (recommended for launch hosting):** build the root `Dockerfile`, which compiles `dist/webpage/` and serves it from Caddy (`Caddyfile`) with the client's security headers, cache policies, client-route rewrites, and `/healthz` endpoint. See [docs/ops/railway-hosting.md](./docs/ops/railway-hosting.md) for Railway setup and variables.
2. **Static hosts (e.g. Cloudflare Pages via `wrangler.json`):** run `npm run build` and serve `./dist/webpage/`. The build emits `_headers` and `_redirects` inside `dist/webpage/`.

### Build-time configuration

All settings are read during `npm run build` (or passed as Docker `--build-arg` / Railway service variables):

- `VER` (or Railway's auto-injected `RAILWAY_GIT_COMMIT_SHA`): build revision embedded in `/getupdates`, `service.js`, stylesheet cache-busting, and the AGPL source link. Falls back to `git rev-parse HEAD`, then `"dev"`.
- `MACHLOKET_SOURCE_URL`: repository URL linked from Settings → Instance Info → Client information (`<repository>/tree/<revision>`). Required by AGPL-3.0 section 13 if you deploy modified code.
- `MACHLOKET_DEFAULT_INSTANCE_URL`: default Spacebar server URL placed first in `/instances.json` (e.g. `https://api.machloket.chat`). Setting it also leaves out the public "Local server" entry, which only makes sense on a LAN, and has the bundled Caddy pass `/rules` and `/privacy` on to that server. Optional companions: `MACHLOKET_DEFAULT_INSTANCE_NAME` (defaults to the URL's hostname) and `MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION`. When unset, a local git-ignored `docs/local/instances.json`, if present, still leads `/instances.json` for local development.
- `MACHLOKET_PUBLIC_ORIGIN`: public client origin (e.g. `https://machloket.chat`) used to rewrite root-relative `og:image` meta tags to absolute URLs for social link previews.

### Static-host assumptions and rewrites

If you serve `./dist/webpage/` on a static host other than the bundled Caddyfile:

- Serve `404.html` with HTTP 404 for unknown paths (do **not** fall back missing `/assets/*` files to HTML).
- Serve `index.html` for directories and `<path>.html` for extensionless page URLs (e.g. `/app` → `/app.html`).
- Rewrite (HTTP 200, not redirect):
  - `/channels` and `/channels/*` → `/app.html`
  - `/invite/*` → `/invite.html`
  - `/template/*` → `/template.html`
- Send the security headers emitted in `dist/webpage/_headers` (`Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`) on every response.
- Do not cache `/getupdates` or `/files.json` (`Cache-Control: no-store`); revalidate HTML pages, `/service.js`, `/instances.json`, and `/manifest.json` (`Cache-Control: no-cache`); cache content-hashed `/assets/*` long-term (`public, max-age=31536000, immutable`).
