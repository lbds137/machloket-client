# Railway Hosting Guide (`client` service)

Machloket Client deploys as a standalone static-site container (`Dockerfile` + `Caddyfile`) in the same Railway project (`machloket`) as `machloket-server`.

## Topology and origins

- **Separate origins for cookie auth:** per `docs/design/token-storage.md`, browser same-site httpOnly cookie sessions require the client and API to share a site on **distinct origins** — for example:
  - Client: `https://machloket.chat`
  - Server (API + gateway): `https://api.machloket.chat`
- Serving the client from the API host disables cookie mode.
- Two generated `*.up.railway.app` addresses are different sites (`up.railway.app` is on the public suffix list), so cookie sign-in needs a custom domain for both.
- The server's `clientOrigins` / CORS allowlist must list the client's exact origin (`https://machloket.chat`).

## Service configuration

| Setting              | Value                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| Builder              | `Dockerfile` (`/Dockerfile`)                                                                                   |
| Port                 | `8080` (binds `:$PORT`, default `8080`); set `PORT=8080` on the service so it matches the domain's target port |
| Healthcheck path     | `/healthz` (returns HTTP 200 `ok`, `Cache-Control: no-store`)                                                  |
| Custom domain (prod) | `machloket.chat` (target port `8080`; move from `placeholder` at launch)                                       |
| Ops config           | `.railway-ops.json` (`envs: dev/prod`, `protected: ["prod"]`, `services: ["client"]`)                          |

## Build-time variables

Set these as Railway service variables on the `client` service. Because they are consumed during `npm run build` (declared as `ARG` in `Dockerfile`), changing any of them requires a rebuild (`railway-ops redeploy dev client --rebuild --yes` for `dev`, or `railway-ops redeploy prod client --rebuild --confirm-protected prod --yes` for `prod`, since `.railway-ops.json` marks `prod` protected), not an image-reusing redeploy. Run `railway-ops` from a checkout linked to the `machloket` Railway project (the server checkout already holds the link; in a standalone client checkout, run `railway link` first).

| Variable                                 | Example (`production`)       | Purpose                                                                                                      |
| ---------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `MACHLOKET_DEFAULT_INSTANCE_URL`         | `https://api.machloket.chat` | Puts this server first in `/instances.json`; drops the "Local server" entry; answers `/rules` and `/privacy` |
| `MACHLOKET_DEFAULT_INSTANCE_NAME`        | `Machloket`                  | Display name in the instance picker (defaults to URL hostname)                                               |
| `MACHLOKET_DEFAULT_INSTANCE_DESCRIPTION` | `The Machloket instance`     | Optional description in the instance picker                                                                  |
| `MACHLOKET_PUBLIC_ORIGIN`                | `https://machloket.chat`     | Rewrites `og:image` meta tags to absolute URLs                                                               |
| `MACHLOKET_SOURCE_URL`                   | _(unset for upstream repo)_  | Overrides AGPL-3.0 §13 source link repository URL                                                            |
| `VER`                                    | _(unset on Git deploys)_     | Overrides build revision; Railway auto-injects `RAILWAY_GIT_COMMIT_SHA`                                      |

## The server's own pages

`GET /rules` and `GET /privacy` on the client's address are pages the API server writes, so Caddy passes those two exact paths on to it, without the visitor's cookies (the address, browser and referring page do reach it, as on any request to the server). The server is the one the build names in `MACHLOKET_DEFAULT_INSTANCE_URL` (its origin: a path in that URL is not used); `vite.config.js` writes the routes to `dist/caddy-server-pages.caddy` (`src/webpage/utils/serverPages.ts`).

- No server named: both paths are ordinary 404s.
- The server answers 404 (it does until the texts are approved): the client's 404 page shows.
- The server takes over 10 seconds: a plain `504 Gateway Timeout`.
- The server is unreachable, or answers anything but a page with its own Content-Security-Policy (an error page, a redirect): a plain `502 Bad Gateway`.
- `/rules/` with a trailing slash is a 404, so set the server's `tosPage` without one.
- The service worker leaves both paths alone, so a cached copy never shows.

`node scripts/hosting-smoke.mjs` (after `npm run build`; needs a `caddy` binary) checks this and the headers below against a stand-in server. CI's `hosting` job runs it with the Caddy version the `Dockerfile` pins.

## Security headers and caching

Railway's edge does not add security headers or honour Cloudflare Pages `_headers` / `_redirects`. `vite.config.js` emits `dist/caddy-headers.caddy` from the single source of truth `src/webpage/utils/contentSecurityPolicy.ts`, and `Caddyfile` imports it on both normal responses and `handle_errors`:

- `Content-Security-Policy` (matches `e2e/csp.spec.ts` and `_headers`); not on the server's own pages, which carry their own
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security: max-age=31536000`
- `-Server`

Caching rules in `Caddyfile`:

- `/assets/*`: `public, max-age=31536000, immutable`, served without SPA fallback so missing chunks return HTTP 404 (`/404.html`, `Cache-Control: no-cache`).
- `/getupdates`, `/files.json`, `/healthz`: `no-store`.
- HTML routes (`/`, `/channels*`, `/invite/*`, `/template/*`, `/app`, `/login`, `/register`, etc.), `/service.js`, `/instances.json`, `/manifest.json`: `no-cache`.
- `/_headers` and `/_redirects` return HTTP 404.

## Post-deploy verification

After deploying to Railway, verify from outside the container. For a few seconds after a deploy the edge can answer 404 itself (with an `x-railway-fallback` header); wait and retry.

```bash
ORIGIN=https://machloket.chat
curl -sI "$ORIGIN/healthz"                     # 200, Cache-Control: no-store
curl -sI "$ORIGIN/"                            # 200, CSP + nosniff + HSTS; Server is not "Caddy" (Railway's edge sends its own)
curl -sI "$ORIGIN/channels/@me"                # 200, same security headers, no-cache
curl -sI "$ORIGIN/assets/does-not-exist.js"    # 404 (not 200 HTML)
curl -sI "$ORIGIN/_headers"                    # 404
curl -sI "$ORIGIN/rules"                       # 200 with one CSP, the server's; 404 until the server publishes it
curl -s  "$ORIGIN/getupdates"                  # 40-char git SHA (not "dev")
curl -s  "$ORIGIN/instances.json"              # first entry is api.machloket.chat; no {hostname} entry
```
