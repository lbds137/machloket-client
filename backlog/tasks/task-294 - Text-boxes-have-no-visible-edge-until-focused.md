---
id: TASK-294
title: Text boxes have no visible edge until focused
status: Done
assignee: []
created_date: '2026-12-23T07:33:40Z'
updated_date: '2026-12-23T09:51:48Z'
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
- [x] #1 Every text input's edge has at least 3:1 contrast with what is around it, in each theme
- [x] #2 The focused look stays distinct from the resting one
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Every text field takes its resting edge from --text-input-edge (themes.css), and a focused one gets a thicker edge. darkThemeContrast.test.ts checks 17 kinds of field on every theme.

After review: the edge is measured over each field's own fill, and it is 78% of the text colour. The focus ring is inside the field so nothing clips it. The header search, message edit, emoji, sticker and forum search are covered too, 22 kinds in all. The message composer is not: it has its own task (TASK-300), waiting on Lila. A chosen option in a searchable select had the same light blue under light text, and now reads at 4.5:1.
<!-- SECTION:NOTES:END -->
