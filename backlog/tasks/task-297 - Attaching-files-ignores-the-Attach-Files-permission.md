---
id: TASK-297
title: Attaching files ignores the Attach Files permission
status: To Do
assignee: []
created_date: '2026-12-23T09:16:33Z'
labels:
  - bug
dependencies: []
priority: medium
ordinal: 221960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-296, from code reading. Nothing in src/webpage asks for ATTACH_FILES before attaching: the upload button, a paste and a drop all put files in the draft in a channel where the user may send but not attach, and the send then fails at the server. attachFiles in src/webpage/index.ts is the one place all three pass through; Discord hides the upload entry there.
<!-- SECTION:DESCRIPTION:END -->
