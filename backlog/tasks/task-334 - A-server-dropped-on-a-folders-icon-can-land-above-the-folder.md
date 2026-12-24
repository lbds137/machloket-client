---
id: TASK-334
title: A server dropped on a folder's icon can land above the folder
status: Done
assignee: []
created_date: '2026-12-24T03:32:54Z'
updated_date: '2026-12-24T05:04:45Z'
labels: []
dependencies: []
priority: medium
ordinal: 258960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the review of TASK-331, by reading; confirm it in the app first. The drop and dragover handlers in makeGuildDragable (src/webpage/localuser.ts) compare event.offsetY, which counts from the element under the pointer, with the height of the whole row. Over a child of the folder (its icon, or a gap in the open list) a drop in the middle can count as one near the top edge, so the server goes above the folder instead of into it. Count from the row's own top edge in both handlers.
<!-- SECTION:DESCRIPTION:END -->
