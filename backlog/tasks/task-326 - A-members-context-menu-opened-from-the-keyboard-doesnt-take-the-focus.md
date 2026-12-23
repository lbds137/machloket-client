---
id: TASK-326
title: A member's context menu opened from the keyboard doesn't take the focus
status: To Do
assignee: []
created_date: '2026-12-23T21:46:36Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 250960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while doing TASK-312, from code reading. Member rows are Tab stops since PR #434, so the menu key can open their context menu, but the menu doesn't take the focus. utils/panelFocus.ts has the way in and out for panels. Check the other rows that have a menu (messages, channels) at the same time.
<!-- SECTION:DESCRIPTION:END -->
