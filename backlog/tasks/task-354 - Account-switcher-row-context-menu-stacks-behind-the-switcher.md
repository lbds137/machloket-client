---
id: TASK-354
title: Account switcher row context menu stacks behind the switcher
status: To Do
assignee: []
created_date: '2026-12-25T02:54:04Z'
labels:
  - accessibility
dependencies: []
priority: low
type: bug
ordinal: 278960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-352 sweep, read from the code. .contextmenu has z-index 102 (src/webpage/public/style.css:5756) while .accountSwitcher has z-index 111 (src/webpage/public/style.css:6820), so right-clicking an account row inside the switcher can render its context menu underneath the switcher.
<!-- SECTION:DESCRIPTION:END -->
