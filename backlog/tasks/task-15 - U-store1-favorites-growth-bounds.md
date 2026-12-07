---
id: TASK-15
title: 'U-store1: favorites growth bounds'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-07T03:22:00Z'
labels:
  - store
dependencies: []
priority: medium
ordinal: 270
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
P7 MED growth (inherited): `src/webpage/favorites.ts:146`-163 keeps a full `old` duplicate; frecency keys never evicted (:433-485). All inside the one localStorage.userinfos string -> quota pressure -> the full-storage Dialog with no actionable cause. Fix: prune zero-weight entries, evict frecency, drop the duplicate.

(Line anchors may drift — re-grep the named file at unit time.)
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Landed in PR #282 (4cc883b3, 12-06): compact pending delta replaces persisted old (legacy store.old reclaimed); zero-weight/non-object entries and >90d recentUses pruned in decayScore; MAX_FRECENCY_ENTRIES=100 eviction with the just-used key protected; malformed-store guards; in-flight PATCH snapshot. Review lows #2/#3 carried (docs/local carried-lows); finding 1 filed separately.
<!-- SECTION:NOTES:END -->
