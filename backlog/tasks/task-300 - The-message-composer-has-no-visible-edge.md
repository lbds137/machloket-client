---
id: TASK-300
title: The message composer has no visible edge
status: To Do
assignee: []
created_date: '2026-12-23T09:52:35Z'
updated_date: '2026-12-23T13:12:14Z'
labels:
  - bug
dependencies: []
priority: medium
ordinal: 224960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-294 gave every other text field an edge at 3:1. The composer (#typebox in .outerTypeBox) was left as it is because an edge there changes the look of every channel, which is Lila's call. By computed colours its box is 1.07 to 1.20 to 1 against the chat on five themes, and only the caret shows focus (#typebox:focus-visible has no outline). Recommended: the --text-input-edge border on .outerTypeBox, thicker with :focus-within.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lila, 2026-12-23: yes, the composer gets the same visible edge as the other text fields.
<!-- SECTION:NOTES:END -->
