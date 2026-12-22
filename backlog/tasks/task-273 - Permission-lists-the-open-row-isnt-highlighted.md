---
id: TASK-273
title: 'Permission lists: the open row isn''t highlighted'
status: To Do
assignee: []
created_date: '2026-12-22T12:50:07Z'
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
- [ ] #1 The open row is marked in both lists, by more than colour, and stays marked after the list redraws
<!-- AC:END -->
