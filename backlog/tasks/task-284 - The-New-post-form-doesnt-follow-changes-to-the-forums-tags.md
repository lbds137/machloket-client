---
id: TASK-284
title: The New post form doesn't follow changes to the forum's tags
status: Done
assignee: []
created_date: '2026-12-23T00:27:49Z'
updated_date: '2026-12-23T02:03:31Z'
labels:
  - forum
dependencies: []
priority: low
ordinal: 208960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The New post form of a forum (renderForum in src/webpage/channel.ts) draws the tag buttons once, when it opens. A tag added or renamed elsewhere meanwhile doesn't show, and a picked tag that was removed is still sent in applied_tags. From reading the code, not confirmed at runtime. Found by the review of TASK-280.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A tag added, renamed or removed elsewhere shows in an open New post form, with the text and the other picks kept
- [x] #2 A removed tag is not sent with the new post
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Confirmed by tests: 3 red against the old code. Fixed on branch new-post-tags.

Merged as 842114a1 (PR #399).
<!-- SECTION:NOTES:END -->
