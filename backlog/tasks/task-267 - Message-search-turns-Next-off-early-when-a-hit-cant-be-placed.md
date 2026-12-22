---
id: TASK-267
title: Message search turns Next off early when a hit can't be placed
status: Done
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
- [x] #1 Next follows the server's total_results where that total covers more than the page, not the number of hits left after filtering
- [x] #2 A full page with one unplaceable hit still offers Next
- [x] #3 Lifting a filter that left one page offers Next again
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
mSearch in localuser.ts works out the last page from what the server found. A total of 50 or less is not taken as the end of a full page, since stock Spacebar has sent the page size there. Closing the filter dialog forgets the last page, and an answer overtaken by a newer page, order or filter is ignored. Pinned by messageSearch.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
