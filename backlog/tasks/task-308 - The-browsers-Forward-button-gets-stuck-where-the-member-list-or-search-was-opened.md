---
id: TASK-308
title: >-
  The browser's Forward button gets stuck where the member list or search was
  opened
status: To Do
assignee: []
created_date: '2026-12-23T14:38:53Z'
updated_date: '2026-12-23T15:28:29Z'
labels: []
dependencies: []
priority: medium
ordinal: 232960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the phone layout the member list and the search view each put a marker entry in the history. A pop landing on one always goes back once more (consumeMembersPop, consumeSearchPop), so Forward can never pass it: open the member list in A, open channel B, Back lands on A, Forward bounces to A and B is out of reach. Closing a view with its arrow leaves such a marker ahead as well. Seen by code reading in the review of TASK-302, which brought these views to narrow windows on computers, where Forward and Alt+Right are in easy reach. The handler needs the direction of the move (an index kept in each entry's state would give it).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Since TASK-311 Escape also closes these views, which leaves the same marker ahead as the arrow does.
<!-- SECTION:NOTES:END -->
