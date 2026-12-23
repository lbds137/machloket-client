---
id: TASK-294
title: Text boxes have no visible edge until focused
status: To Do
assignee: []
created_date: '2026-12-23T07:33:40Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 218960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Text inputs and textareas outside settings cards have a transparent border (style.css, the shared input rule), so an empty one shows only by its fill. In the dark theme that fill is #0c0c0c on black, far below the 3:1 that WCAG 1.4.11 asks of a control's edge. Seen on screen in the report menu (2026-12-23), whose own box got an edge in TASK-293; the shared rule still needs one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every text input's edge has at least 3:1 contrast with what is around it, in each theme
- [ ] #2 The focused look stays distinct from the resting one
<!-- AC:END -->
