---
id: TASK-273
title: 'Permission lists: the open row isn''t highlighted'
status: Done
assignee: []
created_date: '2026-12-22T12:50:07Z'
updated_date: '2026-12-22T14:35:28Z'
labels:
  - permissions
dependencies: []
priority: low
ordinal: 197960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the TASK-117 review (code reading, not run). RoleList.buttonListGen (src/webpage/role.ts) stores each row's button in buttonMap under its name, but Buttons.generateHTMLArea (src/webpage/settings.ts) looks it up by the entry's id, so the open row never gets the activeSetting class. redoButtons also rebuilds the buttons without restoring it. Affects the server's role list and a channel's permission list.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The open row is marked in both lists, by more than colour, and stays marked after the list redraws
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #387. The open row carries a bar and aria-current, keyed by id, and keeps them on redraw; two roles of one name no longer share the mark.
<!-- SECTION:FINAL_SUMMARY:END -->
