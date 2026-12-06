---
id: TASK-203
title: Design doc Grounding anchor audit (slice-1/2 drift)
status: Done
assignee: []
created_date: '2026-12-03T06:20:00Z'
updated_date: '2026-12-06T19:16:00Z'
labels: []
dependencies: []
priority: low
ordinal: 134920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
docs/design/account-rekey-convergence.md carries stale line anchors after slices 1-2 (PRs #253/#254): the live utils.ts range cites on the slice-2 amendment bullets (rekeyStoredUsers cited as ~utils.ts:669-694, now :1143; helper cites :700/:740/:387/:899/:1074/:1131/:1396 unverified) drifted as the fold and helpers shifted lines. The dated R2/R3 review records keep old ping/dev-button numbers as HISTORY of those reviews — leave those. Audit = grep every live file.ts:line cite in the doc, re-verify against the merged tree, fix the stale ones, leave the dated records alone.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed by PR #270 (merged e3476008, 2026-12-06; 9/9 CI green, Claude Code Review PASS with zero findings): audited all 128 live path:line anchors in docs/design/account-rekey-convergence.md against main c9227d6a, preserved dated Review record and machloket-server 33563e9a2 cites, and folded PR #269 low #1 (D7 stale anchor-mismatch residual bullet updated to landed D8 item 6.4).
<!-- SECTION:NOTES:END -->
