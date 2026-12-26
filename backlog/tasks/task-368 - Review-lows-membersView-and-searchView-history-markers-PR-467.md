---
id: TASK-368
title: 'Review lows: membersView and searchView history markers (PR #467)'
status: To Do
assignee: []
created_date: '2026-12-26T20:56:11Z'
labels:
  - review-lows
  - navigation
dependencies: []
priority: low
type: chore
ordinal: 292960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (PR #467, verified open on main):

- Decide whether to fix the close->reopen race so membersView isn't left open without a marker, together with searchView.
- Make the marker reuse branch consistent between membersView and searchView (skip vs replaceState), and loosen the test's replaceSpy payload check to match.
- (Optional) Move the shared marker-seat and skip-landing logic into src/webpage/utils/historyMove.ts.
<!-- SECTION:DESCRIPTION:END -->
