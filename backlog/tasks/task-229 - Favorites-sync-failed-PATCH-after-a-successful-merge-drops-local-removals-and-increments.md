---
id: TASK-229
title: >-
  Favorites sync: failed PATCH after a successful merge drops local removals and
  increments
status: In Progress
assignee: []
created_date: '2026-12-07T03:22:00Z'
updated_date: '2026-12-11T01:04:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 160920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #282 review finding 1 (pre-existing on main, not a regression). saveNetwork → startSync(false) runs saveDifs and then setOld(merged), advancing the old baseline to the merged local state before the server has the local changes. If the PATCH then fails, saveLocal writes a store with no pending delta, so the next merge sees local removals as unrecorded (the server copy brings them back) and increments to shared keys as a 0 delta (lost). Fix shape: advance old only on PATCH success, keeping the pre-merge baseline in memory until then. src/webpage/favorites.ts (saveNetwork / startSync / setOld; re-grep at unit time).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A test where the GET succeeds and the PATCH returns non-ok, red first: after a reload, a local removal stays removed and a local increment survives the next merge
- [ ] #2 old advances only after a successful PATCH
<!-- AC:END -->
