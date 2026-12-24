---
id: TASK-335
title: 'Dragging a channel over another channel''s threads: which side it lands on'
status: To Do
assignee: []
created_date: '2026-12-24T05:04:46Z'
labels:
  - ux
dependencies: []
priority: low
ordinal: 259960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: review of PR #443 (TASK-334). A channel's row in the list includes the threads under it, and the threads take no drops of their own, so a drag over a thread counts for the parent row. Since #443 the pointer is measured from the whole row: over the upper part the channel lands before, over the lower threads after. Before #443 a drop over a thread almost always counted as before. By the review's reading and the code, not run. Decide the rule (for example: the channel's own label decides the side, and its threads always mean after), make the drop line show it, and add a test: channel.ts coatDropDiv, channelDrag.test.ts.
<!-- SECTION:DESCRIPTION:END -->
