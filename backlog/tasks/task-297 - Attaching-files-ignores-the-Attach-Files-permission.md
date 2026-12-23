---
id: TASK-297
title: Attaching files ignores the Attach Files permission
status: Done
assignee: []
created_date: '2026-12-23T09:16:33Z'
updated_date: '2026-12-23T11:16:00Z'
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Files join the draft only where the member may attach them: the upload entry, a paste and a drop all ask Channel.takesFiles. A refused paste says why; text copied along with a file still goes in. The + button hides where neither files nor polls are allowed. e2e/composer-drop-target.spec.ts covers it.
<!-- SECTION:FINAL_SUMMARY:END -->
