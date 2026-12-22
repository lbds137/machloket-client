---
id: TASK-262
title: 'Permission editors: saving one switch undoes another moderator''s change'
status: Done
assignee: []
created_date: '2026-12-22T05:08:37Z'
updated_date: '2026-12-22T05:42:42Z'
labels:
  - bug
dependencies: []
priority: medium
type: bug
ordinal: 192920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The role permission editor and the channel overwrite editor saved the whole copy of the switches taken when the entry was opened. If another moderator changed the same role or overwrite meanwhile, the save put the old bits back (a Send Messages lock on a channel, for example). The channel editor was never told of a changed overwrite, only of added or removed ones. The add picker could also write an empty overwrite over a listed member's.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A save sends the switches edited here over the bits stored at save time, for roles and for overwrites
- [x] #2 The open editor follows a change made elsewhere on switches not edited here
- [x] #3 A refused save goes back to the current bits
- [x] #4 Adding someone who already has an overwrite opens it and writes nothing
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Saves send only the switches edited here over the bits stored at send time; the open role and overwrite editors follow changes made elsewhere; refused saves go back to the current bits; the add picker opens an existing overwrite. Follow-up: TASK-263 (mark a switch changed by both). Pinned by permissionConcurrentEdits.test.ts; not run against a live server.
<!-- SECTION:FINAL_SUMMARY:END -->
