---
id: TASK-356
title: Folder-create dialog leaves its outer promise unsettled when dismissed
status: To Do
assignee: []
created_date: '2026-12-25T02:54:07Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 280960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-352 sweep, read from the code. In src/webpage/localuser.ts:3296, the folder-create Dialog inside new Promise<void> sets no onhide callback. Dismissing it with Escape or a click beside it harmlessly skips the folder PATCH, but leaves the promise and closure pending until GC.
<!-- SECTION:DESCRIPTION:END -->
