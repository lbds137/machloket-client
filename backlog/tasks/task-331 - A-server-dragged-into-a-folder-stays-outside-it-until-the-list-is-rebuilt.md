---
id: TASK-331
title: A server dragged into a folder stays outside it until the list is rebuilt
status: To Do
assignee: []
created_date: '2026-12-24T00:40:49Z'
labels:
  - bug
dependencies: []
priority: low
ordinal: 255960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-320, by reading. Dropping a server on a folder appends its icon to the folder's outer element, not to the part that closes (guilds-div-folder; makeFolder and the drop handling in src/webpage/localuser.ts). Closing the folder then leaves that server showing. Confirm it in the app first.
<!-- SECTION:DESCRIPTION:END -->
