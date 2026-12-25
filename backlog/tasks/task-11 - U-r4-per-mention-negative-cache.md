---
id: TASK-11
title: 'U-r4: per-mention negative cache'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-25T11:24:48Z'
labels:
  - render
dependencies: []
priority: low
ordinal: 230
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
R4 LOW/MED perf (render lens): per-mention getUser (`src/webpage/markdown.ts:779`-798); misses are never cached (`src/webpage/localuser.ts:310`-323 finally deletes), so ~600 GETs per render of a message full of unknown mentions, repeated each re-render. Fix: negative cache with TTL + cap distinct resolutions per message (100). Red-first: count fetches.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Resolved in PR #487 (50eca19f): bounded TTL negative cache (5 min / 500 cap) in Localuser.getUser for post-epoch 404/10013 misses with rebuildGen/userMap guard and User.checkuser eviction, plus 100 distinct uncached mention cap per top-level MarkDown.markdown() call. Follow-up review lows recorded in TASK-350.
<!-- SECTION:NOTES:END -->
