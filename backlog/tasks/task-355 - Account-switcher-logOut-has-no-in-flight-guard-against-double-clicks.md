---
id: TASK-355
title: Account switcher logOut has no in-flight guard against double clicks
status: Done
assignee: []
created_date: '2026-12-25T02:54:06Z'
updated_date: '2026-12-25T05:32:49Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 279960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-352 sweep, read from the code. logOut in src/webpage/utils/switcher.ts:80 has no in-flight guard, so double-clicking .logoutButton during the offline retry window can invoke Specialuser.logout twice and open two failed log-out dialogs.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #465 (merged f5672b70): added per-row loggingOut/loggedOut guards and aria-busy on .logoutButton in src/webpage/utils/switcher.ts:86-130, with tests in src/webpage/utils/switcher.test.ts.
<!-- SECTION:NOTES:END -->
