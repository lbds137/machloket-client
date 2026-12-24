---
id: TASK-332
title: The friends page doesn't mark which tab is open
status: Done
assignee: []
created_date: '2026-12-24T01:35:20Z'
updated_date: '2026-12-24T03:41:42Z'
labels: []
dependencies: []
priority: medium
ordinal: 256960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the row of friends tabs nothing shows which one is open; only the list's own heading says so. Discord marks it. Mark the open tab by more than colour, with aria-pressed or aria-current to match, and name the menu button (narrow windows) for what it opens as well as the open tab. Code: openTab in src/webpage/direct.ts, .friendTabs in style.css. From the review of TASK-317.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #440. The open tab has a bar and aria-current, in the row and in the narrow-window menu; the menu button is named for both. The inbox tabs are TASK-333.
<!-- SECTION:NOTES:END -->
