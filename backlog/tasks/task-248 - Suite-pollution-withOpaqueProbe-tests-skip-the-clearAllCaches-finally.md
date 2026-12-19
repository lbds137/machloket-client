---
id: TASK-248
title: 'Suite pollution: withOpaqueProbe tests skip the clearAllCaches finally'
status: Done
assignee: []
created_date: '2026-12-17T21:20:54Z'
updated_date: '2026-12-19T23:44:00Z'
labels:
  - review-lows
dependencies: []
priority: medium
type: bug
ordinal: 179920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Why: a transient Chromium QuotaExceededError inside a withOpaqueProbe call can leave the cdn cache full and cascade failures across every remaining CacheStorage test in service.test.ts — observed during the PR #316 cloud-test runs and carried as a review note.

Fix: run the withOpaqueProbe call sites inside try { ... } finally { await clearAllCaches(); } like the rest of the suite, so a mid-probe quota failure cannot poison the file.

Evidence (2026-12-17, read against main): withOpaqueProbe is defined at service.test.ts:715 and called at :749, :996 and :1032; the :996 cap-seeding and :1032 sentinel-put calls run outside any try/finally (verified). Related note from PR #316 review lines 1-6 of the same area.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged in PR #329 (5375b494, 2026-12-19): wrapped all withOpaqueProbe and sibling CacheStorage-seeding setups in try/finally calling clearAllCaches(), added afterEach clearAllCaches() backstop, and folded TASK-247 PR #311 lows 3 and 4 (servicePrecache.ts + servicePrecache.test.ts). Cloud-test green (task-248-13eb2d4ef5-20261219T232157Z: 310/310 files, 3324/3324 tests, 213 e2e); claude-review PASS with 1 doc low carried as L114 in docs/local/next-pr-lows.md.
<!-- SECTION:NOTES:END -->
