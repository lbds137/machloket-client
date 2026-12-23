---
id: TASK-280
title: An open forum doesn't follow changes to its own tags
status: Done
assignee: []
created_date: '2026-12-22T19:53:54Z'
updated_date: '2026-12-23T01:35:31Z'
labels:
  - forum
dependencies: []
priority: low
ordinal: 204960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The tag row of an open forum is drawn with the post list; a tag added, renamed or removed elsewhere (CHANNEL_UPDATE of the forum) doesn't redraw it. From reading the code, not confirmed at runtime: a removed tag that is still picked stays in forumFilters.tags with no button to unpick it, so the list stays empty until a reload.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A tag added, renamed or removed elsewhere shows in the open forum
- [x] #2 A removed tag leaves the picked filters
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in local commit 7d118317 (branch forum-tags-live), not pushed: suites are held until the weekly reset.

Merged as #397 (dcdc0f07). The New post form's half is TASK-284.
<!-- SECTION:NOTES:END -->
