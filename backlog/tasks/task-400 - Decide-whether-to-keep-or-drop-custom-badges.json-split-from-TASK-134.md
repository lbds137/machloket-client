---
id: TASK-400
title: Decide whether to keep or drop custom-badges.json (split from TASK-134)
status: Done
assignee: []
created_date: '2026-12-28T08:40:18Z'
updated_date: '2026-12-28T10:22:07Z'
labels:
  - docs
  - ux
dependencies: []
priority: low
type: chore
ordinal: 324960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from closed TASK-134 (PR #542, 1a0690bf): custom-badges.json is fetched every load (src/webpage/user.ts:1594) to return {}. Needs owner product call (routed via Deck): drop the file and lookup, or keep for a future Machloket badge set.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed in PR #543 (9beeebd5): deleted src/webpage/public/custom-badges.json and removed fetch/UI/CSS/en.json/mock route/test stubs.
<!-- SECTION:NOTES:END -->
