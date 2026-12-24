---
id: TASK-328
title: A direct message with a deleted account still offers a message box
status: Done
assignee: []
created_date: '2026-12-24T00:40:45Z'
updated_date: '2026-12-24T05:44:56Z'
labels:
  - ux
  - server-joint
dependencies: []
priority: medium
ordinal: 252960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: Machloket Server, 2026-12-23. The server now treats a one-to-one direct message with a deleted account as read-only: sending there answers 400 with code 50007, and so does adding a third person. Reading the history still works. Turn the message box off in such a chat and say why, and leave out adding people.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #444.
<!-- SECTION:NOTES:END -->
