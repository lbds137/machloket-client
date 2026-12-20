---
id: TASK-247
title: 'Review lows: service worker and offline cache'
status: Done
assignee: []
created_date: '2026-12-17T21:20:53Z'
updated_date: '2026-12-20T08:09:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 178920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] PR #302(4) service: revisit the 64-entry opaque-cap churn on emoji-heavy no-cors views (e.g. per-host CORS opt-in so readable images use the 100 MB budget) — decision line: declined in PR #337 (`47cd04c0`); keep the 64-entry opaque LRU working-set cap + dynamic `QuotaExceededError` halving (default SW mode is Unregistered; per-host CORS opt-in risks breaking third-party/self-hosted Spacebar CDNs without ACAO headers; revisit only if real-world emoji-heavy cache churn is observed in Enabled mode).
- [x] PR #302(5) service.test: optional stubbed cache.put QuotaExceededError test (the lifetime comment landed in PR #310; the stubbed test remains) — landed in PR #337 (`47cd04c0`: extracted `src/webpage/utils/serviceCdnQuota.ts` + 7 unit tests in `serviceCdnQuota.test.ts`).
- [x] PR #311(1) service: one-time spurious updates: true for users already in Disabled mode with a pre-existing stale cache marker when persisted === undefined && lastDisabledRev === undefined (baseline at service.ts:812 falls through to lastcache — verified shape) — landed in PR #337 (`47cd04c0`, red-first verified; also synced `/disabled-rev` on up-to-date non-disabled checks).
- [x] PR #311(2) utils: SW.checkUpdates maps an undelivered message (!sent, e.g. Unregistered or failed registration) to upToDate instead of timedOut or an unavailable state (verified: if (!sent) finish(upToDate)) — landed in PR #337 (`47cd04c0`, red-first verified; added `"unavailable"` result + `localuser.updateCheckUnavailable` wiring).
- [x] PR #311(3) service: tiny race in downloadPrecacheFile — clear the body timer immediately after putInCache settles, BEFORE checking ac.signal.aborted — landed in PR #329 (`5375b494`).
- [x] PR #311(4) service: extract a pure helper (`src/webpage/utils/servicePrecache.ts`) to unit-test `parseContentLength` and body-timeout Content-Length scaling (`src/webpage/utils/servicePrecache.test.ts`) — landed in PR #329 (`5375b494`; optional Response.error-vs-throw API-trace test not needed).
<!-- SECTION:DESCRIPTION:END -->
