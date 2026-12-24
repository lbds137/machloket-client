---
id: TASK-331
title: A server dragged into a folder stays outside it until the list is rebuilt
status: Done
assignee: []
created_date: '2026-12-24T00:40:49Z'
updated_date: '2026-12-24T04:10:08Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #441. Confirmed by a test, not by hand in the app: the dropped icon now goes inside the part that closes, and a folder measures its height when it opens. A drop on the folder's own icon is TASK-334.
<!-- SECTION:NOTES:END -->
