---
id: TASK-332
title: The friends page doesn't mark which tab is open
status: To Do
assignee: []
created_date: '2026-12-24T01:35:20Z'
labels: []
dependencies: []
priority: medium
ordinal: 256960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the row of friends tabs nothing shows which one is open; only the list's own heading says so. Discord marks it. Mark the open tab by more than colour, with aria-pressed or aria-current to match, and name the menu button (narrow windows) for what it opens as well as the open tab. Code: openTab in src/webpage/direct.ts, .friendTabs in style.css. From the review of TASK-317.
<!-- SECTION:DESCRIPTION:END -->
