---
id: TASK-282
title: Draw the free text and dropdown questions of a report menu
status: To Do
assignee: []
created_date: '2026-12-22T22:17:24Z'
updated_date: '2026-12-23T01:43:11Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Deferred 2026-12-22. The server's main (f5ab25f21) has no free_text or dropdown in its menus or code; answers go in elements as Record<string, string[]>. How several text fields of one element would be sent is unknown. Trigger: a server menu first uses either kind. Until then the client logs a warning for such an element.
<!-- SECTION:NOTES:END -->
