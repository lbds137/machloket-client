---
id: TASK-248
title: 'Suite pollution: withOpaqueProbe tests skip the clearAllCaches finally'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:54Z'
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
