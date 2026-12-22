---
id: TASK-275
title: Server role editor says nothing when the open role is deleted elsewhere
status: Done
assignee: []
created_date: '2026-12-22T16:13:40Z'
updated_date: '2026-12-22T17:26:30Z'
labels:
  - permissions
dependencies: []
priority: low
type: bug
ordinal: 199960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When someone else deletes the role you have open in Server Settings > Roles, its page stays up, and Save fails with no message. Read from the code (groleUpdate in src/webpage/role.ts, updateRolePermissions in guild.ts), not reproduced. The channel permission list already closes a removed entry, moves to another one and says someone removed it (PR #389, Lila ruling 2026-12-22); do the same here. Was carried low L238.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A role deleted elsewhere while open closes its page, drops the edits, opens another role and says someone removed it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #390: a role deleted elsewhere while open closes its page, drops the edits, opens another role and says so. Your own deletion stays quiet.
<!-- SECTION:FINAL_SUMMARY:END -->
