---
id: TASK-40
title: 'U-sw1 riders: CheckUpdate concurrency + offline test controls'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T13:28:04Z'
labels:
  - sw
  - deferred
dependencies: []
priority: low
ordinal: 610
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
(a) A port CheckUpdate clears checkedrecently and can start a second concurrent check while a getfile-driven one is mid-download — share one in-flight promise in checkCache. Trigger: next checkCache/CheckUpdate touch.
(b) Offline-window/registerSuccess/fallback tests need a same-origin network-failure control (the middleware would need a generic path override — production edit is its own decision).
(c) Pins owed: marker-after-download ordering + no-ports tryToClose (need a hanging-/files.json control) — fold into the next service.test.ts touch.
(d) Cosmetic: the buildRevisionPlugin transform returns no sourcemap (rollup warning) — fix only if it gets noisy.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Partial: (a) CheckUpdate / checkCache concurrency coalescing (`inFlightCheck`) landed in PR #310 (merged 2026-12-13 as `25858302`, head `5e57cabd`); (b), (c), and (d) remain open.

Resolved in PR #546 (merged 71c7a845, 2026-12-28). (a) Already landed in PR #310 (25858302). (b) Added VITEST-only /__test/sw-fail middleware in vite.config.js (strictly inside if (process.env.VITEST)) + service.test.ts tests for offlineOnly cache fallback, registerFailure/registerSuccess threshold & reset (cached /__test/sw-online-probe + separate /__test/sw-offline-probe), and enabled cache/503 fallback. (c) Added service.test.ts tests for marker-after-download ordering (filesDelayMs: 1200 with 400 ms mid-delay check) and no-ports tryToClose (count >= 1). (d) build-revision plugin in vite.config.js now returns {code, map: null}, clearing Rolldown [SOURCEMAP_BROKEN]. Ruled out: 30s OFFLINE_PROBE_MS real-time expiry test (src/webpage/service.ts:961; would require 30s real wait or production clock hook).
<!-- SECTION:NOTES:END -->
