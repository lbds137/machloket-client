---
id: TASK-366
title: Verify real menu key press on a context menu in Firefox
status: Deferred
assignee: []
created_date: '2026-12-26T20:56:09Z'
labels:
  - review-lows
  - accessibility
  - e2e
dependencies: []
priority: low
type: chore
ordinal: 290960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (PR #457):

- Firefox: a real key press on a menu is unverified, as Playwright's Firefox sends no contextmenu for it.

Resume trigger: Playwright's Firefox sends contextmenu for the menu key, or a manual Firefox verification pass is scheduled.
<!-- SECTION:DESCRIPTION:END -->
