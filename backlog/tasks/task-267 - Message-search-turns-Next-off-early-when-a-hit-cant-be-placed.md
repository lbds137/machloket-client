---
id: TASK-267
title: Message search turns Next off early when a hit can't be placed
status: To Do
assignee: []
created_date: '2026-12-22T06:22:25Z'
updated_date: '2026-12-22T06:22:25Z'
labels: []
dependencies: []
priority: medium
ordinal: 194940
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
localuser.ts drops a hit whose channel it doesn't know, then takes fewer than 50 remaining hits to mean the last page. One dropped hit on a full page turns Next off for the whole search. The "total_results shall be ignored" FIXME is out of date: the server's count has been right since server TASK-92/TASK-248 (server TASK-166 records it). Recommended before launch; the archived-thread half is TASK-268.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Next follows the server's total_results, not the number of hits left after filtering
- [ ] #2 A full page with one unplaceable hit still offers Next
<!-- AC:END -->
