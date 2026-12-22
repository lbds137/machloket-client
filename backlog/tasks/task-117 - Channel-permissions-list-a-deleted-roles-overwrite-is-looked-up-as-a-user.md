---
id: TASK-117
title: 'Channel permissions list: a deleted role''s overwrite is looked up as a user'
status: Done
assignee: []
created_date: '2026-11-24T13:46:00Z'
updated_date: '2026-12-22T12:45:51Z'
labels:
  - permissions
dependencies: []
priority: low
ordinal: 48920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-13. Channel.getOverwrites (src/webpage/channel.ts ~123-130) classifies each overwrite as a role when guild.roleids has its id and otherwise calls localuser.getUser(id). An overwrite whose role was deleted (server type 0) is then fetched as a user. Code-reading suggests a broken or missing row in the channel's permission settings list; not runtime-confirmed. After TASK-13, Channel.overwriteTypes holds the server's type per overwrite, so the classification can read it (type 0 with no role: show it as a deleted role, or let the owner remove it) instead of guessing. Check what Discord shows for a deleted role's lingering overwrite before choosing the display.

Carried low (PR #279 review, 12-06): in the same display family — consider a placeholder row (raw id) in Channel.getOverwrites when a user lookup fails, so the overwrite stays visible/editable. Ride this task's PR.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A deleted role's overwrite shows under its own id, without a user lookup, and can be removed
- [x] #2 A member who can't be found keeps the overwrite's id and can be removed
- [x] #3 A row leaves the open list when its overwrite is removed, and a late lookup can't bring it back
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Correction to the description: the row was not missing. User.resolve answers an unknown id with a stand-in user whose id is 0, so the row showed under id 0, and its Remove and Save went to /permissions/0. Only a lookup that failed for another reason dropped the row.

Now such an overwrite is a row named @unknown-role or @unknown-user with its id. Its page has a short note and a Remove button, no switches (Lila's choice, 2026-12-22: the server refuses a save for a missing role or member, but accepts the removal). Removals in the open list go by id. Also closes the carried low from PR #279. What Discord shows for this was not checked.
<!-- SECTION:FINAL_SUMMARY:END -->
