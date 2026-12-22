---
id: TASK-282
title: Draw the free text and dropdown questions of a report menu
status: To Do
assignee: []
created_date: '2026-12-22T22:17:24Z'
labels:
  - reporting
dependencies: []
priority: low
ordinal: 206960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The report window (src/webpage/reporting/report.ts) draws nothing for free_text and dropdown elements, and notFilled() doesn't count them, so a menu using one would send the report without that answer. Counted 2026-12-22: none of the server's ten stock menus uses either. Found by the review of PR #395.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Both kinds show and their answers are sent
- [ ] #2 A required one left empty keeps Submit from sending
<!-- AC:END -->
