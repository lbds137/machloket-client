---
id: TASK-208
title: Cluster the store's open tasks by area
status: Done
assignee: []
created_date: '2026-12-03T18:07:00Z'
updated_date: '2026-12-06T20:10:00Z'
labels: []
dependencies: []
priority: low
ordinal: 139920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deck 12-03, relaying a Fable review suggestion: 'if your queue has room, cluster MC's 89 open lows by area the same way' (DP clustered its lows the same way). Sweep backlog/tasks + docs/local/carried-lows.md, group open items by area (store, apiFetch, theme, e2e, CI, ...) so a themed PR can sweep its area's lows in one pass. Queue-gated: run when the TASK-195 slices drain. Filed 12-03.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-06: Clustered all 135 remaining open tasks (46 MEDIUM, 89 LOW) and 31 unlanded carried-low entries across 11 areas into docs/local/task-clusters.md (verified 135/135 coverage, 0 duplicates/missing).
<!-- SECTION:NOTES:END -->
