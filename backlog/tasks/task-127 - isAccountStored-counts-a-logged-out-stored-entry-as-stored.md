---
id: TASK-127
title: isAccountStored counts a logged-out stored entry as stored
status: Deferred
assignee: []
created_date: '2026-11-24T16:01:00Z'
updated_date: '2026-12-27T11:04:08Z'
labels:
  - accounts
  - deferred
dependencies: []
priority: low
ordinal: 58920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
isAccountStored (src/webpage/utils/storage/settingOverlay.ts) answers by uid presence in the stored userinfos. A stored entry for the same uid that is marked loggedin:false (a signed-out account kept in the list), re-authenticated on a full store, reads as stored, so the boot skips the 'signed in for this session only' Dialog although the new sign-in is session-only. Check what loggedin:false entries hold, then red-first. Found in TASK-6's review.

12-10 investigation (deep-row drain): no code path sets loggedin:false on a stored userinfos entry (localuser.ts has no loggedin refs; utils.ts writes are member/in-memory json), so the isAccountStored skip is unreachable today. Deferred: brief the guard if D8 or a logout flow starts persisting the flag.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Moved to Deferred. Trigger: if D8 or a logout flow starts persisting loggedin:false on stored userinfos entries.
<!-- SECTION:NOTES:END -->
