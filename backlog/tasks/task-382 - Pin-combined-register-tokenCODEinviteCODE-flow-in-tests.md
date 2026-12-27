---
id: TASK-382
title: Pin combined /register?token=CODE&invite=CODE flow in tests
status: Done
assignee: []
created_date: '2026-12-27T07:07:41Z'
updated_date: '2026-12-27T07:50:37Z'
labels:
  - auth
  - testing
dependencies: []
priority: medium
ordinal: 306960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add test coverage pinning that /register?token=CODE&invite=CODE sends both signup token and invite code through register.ts. (Invitation text sent alongside a signup code awaits Lila's approval.)
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Merged PR #510 (a8a8f495). 1 claude-review round PASS (0M/4L); 4 lows logged on TASK-376.
<!-- SECTION:NOTES:END -->
