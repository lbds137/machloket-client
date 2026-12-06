---
id: TASK-225
title: >-
  D8 forward remove(): a header record at the moved-to key is dropped without a
  server logout
status: Done
assignee: []
created_date: '2026-12-06T14:02:00Z'
updated_date: '2026-12-06T14:50:00Z'
labels:
  - security
  - rekey
dependencies:
  - TASK-199
priority: medium
ordinal: 156920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #265 claude-review (low 2, PASS 8e17ad50). D8.2's forward resolution deletes the stored record at `to` and hands a cookie record to pendingLogouts, but a HEADER record at `to` can hold a different session than the remover's (a READY rotation, or a separate login a move carried there). With no live holder, its token is deleted without POST /auth/logout, so that server session stays valid until expiry. A live holder is covered by D8.5's ended-elsewhere logout. Fix in slice 1 with the forward-remove code: have remove() send one best-effort logout with the `to` record's token when it differs from the remover's (or record it as a stated residual in D8). Same-account only; no cross-account exposure.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in PR #267 (merged 9ebbb802 2026-12-06): endForwardRecordSession sends the moved-to header record's own best-effort logout (trailing slash trimmed), pinned in removalConvergence.test.ts.
<!-- SECTION:NOTES:END -->
