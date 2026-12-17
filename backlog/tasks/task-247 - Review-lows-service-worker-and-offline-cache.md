---
id: TASK-247
title: 'Review lows: service worker and offline cache'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:53Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 178920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [ ] PR #302(4) service: revisit the 64-entry opaque-cap churn on emoji-heavy no-cors views (e.g. per-host CORS opt-in so readable images use the 100 MB budget) — decision line.
- [ ] PR #302(5) service.test: optional stubbed cache.put QuotaExceededError test (the lifetime comment landed in PR #310; the stubbed test remains).
- [ ] PR #311(1) service: one-time spurious updates: true for users already in Disabled mode with a pre-existing stale cache marker when persisted === undefined && lastDisabledRev === undefined (baseline at service.ts:812 falls through to lastcache — verified shape).
- [ ] PR #311(2) utils: SW.checkUpdates maps an undelivered message (!sent, e.g. Unregistered or failed registration) to upToDate instead of timedOut or an unavailable state (verified: if (!sent) finish(upToDate)).
- [ ] PR #311(3) service: tiny race in downloadPrecacheFile — clear the body timer immediately after putInCache settles, BEFORE checking ac.signal.aborted (current order: putInCache, aborted check, clearTimeout — verified).
- [ ] PR #311(4) service: extract a pure helper to unit-test the body-timeout Content-Length scaling (60 s floor, scaling via PRECACHE_MIN_BYTES_PER_SEC at service.ts:66-69) plus the optional Response.error-vs-throw API-trace test; parseContentLength is module-private and untested (verified).
<!-- SECTION:DESCRIPTION:END -->
