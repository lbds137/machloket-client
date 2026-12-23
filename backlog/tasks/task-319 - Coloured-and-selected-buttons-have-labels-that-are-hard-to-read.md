---
id: TASK-319
title: Coloured and selected buttons have labels that are hard to read
status: To Do
assignee: []
created_date: '2026-12-23T18:19:23Z'
labels: []
dependencies: []
priority: medium
ordinal: 243960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Left from TASK-306, which fixed the plain button. Ratios computed from the CSS in review, 2026-12-23, not yet measured in a browser; 4.5:1 is the minimum for text.

- .buttonPrimary at rest (style.css): WHITE 1.57, Dark 3.49, Dark-Accent 3.90. The label takes the theme's text colour over the accent; it needs a label colour chosen for the fill.
- WHITE .interButton under the pointer: about 1.04 on the primary one (the fill is mixed with black under dark text).
- .selectedB (search, New and Old): WHITE 1.99, Light 4.21.
- Soft text on .commandRowSelected: Dark 3.79, WHITE 4.25, Dark-Accent 3.52.
- Offline members' names in the member list are at half opacity (not measured).

Extend the button test in darkThemeContrast.test.ts to these, red first.
<!-- SECTION:DESCRIPTION:END -->
