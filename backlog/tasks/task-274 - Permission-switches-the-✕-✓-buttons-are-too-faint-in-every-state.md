---
id: TASK-274
title: 'Permission switches: the ✕ / ✓ buttons are too faint in every state'
status: Done
assignee: []
created_date: '2026-12-22T14:21:39Z'
updated_date: '2026-12-22T16:18:56Z'
labels:
  - permissions
  - accessibility
dependencies: []
priority: medium
ordinal: 198960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen in screenshots taken for TASK-273; measured from their pixels (best pixel of the glyph against its button background). Unselected: Dark deny 1.42:1, allow 1.62:1, unset 1.95:1; Light deny 1.34:1, allow 1.19:1, unset 1.69:1. Selected allow: Dark 3.09:1, Light 1.34:1. The bar is 4.5:1 for the glyphs as text, 3:1 as graphics. Cause: .permBtn has opacity 0.35 until hover or focus, and .permBtn-allow / .permBtn-deny use one fixed green and red in all themes (src/webpage/public/style.css). Other themes and selected deny not measured.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each of the three buttons meets 3:1 against its background, selected and not, in all six themes, checked in darkThemeContrast.test.ts
- [x] #2 The selected button is told apart by more than colour
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #389 (25487c6f), 2026-12-22. The off state of the on/off switch is a separate task, TASK-276.
<!-- SECTION:NOTES:END -->
