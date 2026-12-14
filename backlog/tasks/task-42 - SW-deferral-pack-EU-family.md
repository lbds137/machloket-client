---
id: TASK-42
title: SW deferral pack (EU family)
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T05:06:00Z'
labels:
  - sw
  - deferred
dependencies: []
priority: medium
ordinal: 630
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Needs the SW harness (service.ts is not importable in a page test) — before any non-default SW mode is offered as default/recommended:
- EU-1 state lost on idle termination; EU-2 respondWith after an await re-sends the request in the dev intercept path; EU-3 CDN cache stores error responses under a query-less key (fix: if (f.ok) before putInCache, service.ts ~284).
- EU-6: SW.postMessage polls forever when registration fails and start() never resolves; SW.checkUpdates never resolves in the default mode (the check-update button hangs).
- "Disabled" behaves like "Enabled" (service.ts:206 checks "false", setMode sends "disabled").
- Dev-server stale code (toPath drops the query; HMR ?t= cached; /files.json falls back to index.html).
- ~61MB precached regardless of mode (emoji fonts + changelog art) — phone data cost.
- HTML precached as /index.html but looked up as ./index; downloadAllFiles does not await cachePath/putInCache; SW.setMode(Unregistered) throws when nothing was registered; service.ts:275/285 executor hangs on failure.
- Decide whether daily phone use runs the dev server or a production build (worker/install/offline behave only on a build).
- npm audit: 2 build-time highs (nanoid, postcss) — trigger: next dependency bump, or at once if the dev server is exposed beyond the LAN.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Owner ruling 2026-11-19 (ask tool): daily phone use runs a PRODUCTION build, not the dev server. The dev-server-vs-build bullet is settled; SW fixes in this pack are judged on a build.

Ultrareview 2026-12-05 (main 26903abe), code-read confirmed: re-found EU-2 (service.ts ~403-408: respondWith after await fetch; the throw is swallowed and the page re-sends, so API POSTs double — duplicate messages/actions while interceptApiTraces is on; fix: respondWith(fetch(...).then(r => {inspect r.clone(); return r;}))) and EU-3 (~388-390 putInCache with no f.ok check; a 403/404/5xx stays pinned across reloads). Query-less key's size-param half filed as TASK-219.

Partial: EU-3 (skip caching non-OK / 206 CDN responses) landed in PR #302 (merged 2026-12-13 as 4beea506 + a228b95d, head 940493be); remaining TASK-42 items stay open. Notes from PR #302 review: (a) EU-3 applies only to readable responses — opaque (no-cors) cross-origin error responses expose status 0 and remain cached; (b) the 64-entry opaque cap may churn on emoji-heavy no-cors views (revisit e.g. per-host CORS opt-in so readable images share the 100 MB budget).

Partial: EU-1 (persisted SW mode across idle worker termination via Cache Storage `/mode` with generation guard), EU-2 (synchronous `onFetch` + non-double-POST API trace intercept), EU-6 (`SW.postMessage` awaiting `startPromise`, workerless `start()`, `checkUpdates`/`isValid` settling cleanly without listener leaks, `setMode(Unregistered)` posting `close`), `"Disabled"` fail-closed mode normalization, and `/*.html` precache lookup keys (+ clean-URL redirect cleanup) landed in PR #310 (merged 2026-12-13 as `25858302`, head `5e57cabd`). Already resolved prior to PR #310: `downloadAllFiles` awaiting `cachePath`/`putInCache`, `SW.setMode(Unregistered)` null-safe guard, `onFetch` CDN rejection handling, and the dev-server-vs-build ruling (2026-11-19: phone runs production build). Remaining open in TASK-42: (1) ~46 MB precache size on disk (measured `du -sh dist/webpage/*`: `40M` `emoji/`, `4.9M` `assets/`) regardless of mode — phone data cost; (2) `npm audit` build-time highs (trigger: next dependency bump, or at once if dev server is exposed beyond LAN).

Done: remaining precache trimming + Disabled-mode precache gating landed in PR #311 (merged 2026-12-14 as 216b3daf6b5cef2783d0267996c73cfb411793b0, head c42961ceb91d4ab5f331d56392e11e16ae00fe55; Trap 49 verified empty). prunePrecacheTree in vite.config.js excludes emoji/, home/, features/, host config, SW metadata, and crawler files, cutting prod !dev precache from ~41.8 MB to 2.12 MB (129 files). Disabled mode detects updates via persisted save /disabled-rev without downloading files.json or writing cache, and leaving Disabled reopens checkedrecently. Also folded all 5 PR #310 lows and fixed offlineOnly cacheLookupKey write-through. npm audit --audit-level=high verified 0 vulnerabilities (nanoid/postcss highs already resolved).
<!-- SECTION:NOTES:END -->
