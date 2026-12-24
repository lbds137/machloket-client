---
id: TASK-352
title: >-
  The dialog for a failed log-out closes the account switcher, and Escape leaves
  the log-out hanging
status: To Do
assignee: []
created_date: '2026-12-24T19:24:35Z'
labels:
  - accessibility
dependencies: []
references:
  - TASK-349
priority: medium
type: bug
ordinal: 276960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the review of TASK-349, read from the code, not yet reproduced; older than that change. Specialuser.logout (utils/utils.ts) asks in a dialog whether to go on when the server can't be reached. (1) A click on its buttons reaches closeIfOutside in contextmenu.ts, which takes it for a click outside the account switcher and closes that, also on Cancel. (2) Only the two buttons settle the promise: closed with Escape or a click beside it, the dialog leaves logout() waiting for ever. It should count as Cancel. Reproduce each first, and check what other dialogs opened from a menu or the switcher do.
<!-- SECTION:DESCRIPTION:END -->
