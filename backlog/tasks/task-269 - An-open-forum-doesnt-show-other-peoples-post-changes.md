---
id: TASK-269
title: An open forum doesn't show other people's post changes
status: Done
assignee: []
created_date: '2026-12-22T06:22:25Z'
updated_date: '2026-12-22T20:16:29Z'
labels: []
dependencies: []
priority: low
ordinal: 194960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
forumSearch draws the post list, and only opening the forum or its own controls call it. From reading the code (not confirmed at runtime): a post someone else creates, renames, retags or deletes reaches the sidebar but not the open forum until it's reopened.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A post created, renamed, retagged or deleted elsewhere shows in the open forum
- [x] #2 The redraw keeps the scroll position, the typed search and the filters
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #393 (186ca3e6). Posts already on show followed their own rename and retag before; create, delete and moving in or out of a filter did not. The server sends thread edits as CHANNEL_UPDATE and has no THREAD_UPDATE emitter (read at 8a1540225).
<!-- SECTION:NOTES:END -->
