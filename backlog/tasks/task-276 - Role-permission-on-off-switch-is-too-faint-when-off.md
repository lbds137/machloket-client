---
id: TASK-276
title: Role permission on/off switch is too faint when off
status: Done
assignee: []
created_date: '2026-12-22T16:13:42Z'
updated_date: '2026-12-22T17:26:32Z'
labels:
  - permissions
  - accessibility
dependencies: []
priority: medium
type: bug
ordinal: 200960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The off state of .permSwitch (src/webpage/public/style.css) is a 12% black fill with a 20% grey border and a white thumb. Worked out from the CSS, not measured from pixels: about 1.3:1 on the WHITE theme. The bar is 3:1. TASK-274 fixed the three-button switches only.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The switch meets 3:1 against its background, on and off, in all six themes, checked in darkThemeContrast.test.ts
- [x] #2 On and off are told apart by more than colour
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #390: off is an outline with the thumb at the start, on is a filled box with it at the end. At least 3:1 in all six themes at rest and focused; hovering adds no fill.
<!-- SECTION:FINAL_SUMMARY:END -->
