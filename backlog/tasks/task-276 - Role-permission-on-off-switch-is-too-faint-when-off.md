---
id: TASK-276
title: Role permission on/off switch is too faint when off
status: To Do
assignee: []
created_date: '2026-12-22T16:13:42Z'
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
- [ ] #1 The switch meets 3:1 against its background, on and off, in all six themes, checked in darkThemeContrast.test.ts
- [ ] #2 On and off are told apart by more than colour
<!-- AC:END -->
