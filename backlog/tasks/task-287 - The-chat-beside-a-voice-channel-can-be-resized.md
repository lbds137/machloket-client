---
id: TASK-287
title: The chat beside a voice channel can be resized
status: Done
assignee: []
created_date: '2026-12-23T02:05:19Z'
updated_date: '2026-12-23T03:48:27Z'
labels: []
dependencies: []
priority: low
ordinal: 211960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In a voice channel with its chat open, the two areas share the width evenly and can't be changed. Fermo f805c59a adds a drag handle between them and remembers the width. Ours would also need a keyboard way to move it (seyag accessibility skill).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Dragging the edge between the call and its chat changes their widths, and the width is kept
- [x] #2 The edge can be moved with the keyboard
<!-- AC:END -->
