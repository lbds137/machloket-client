---
id: TASK-216
title: Group DM mention badge takes the group's icon out of its DM-list row
status: To Do
assignee: []
created_date: '2026-12-05T17:06:00Z'
labels:
  - dms
  - ui
dependencies: []
priority: medium
ordinal: 147920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

direct.ts Group.makeIcon (~705) returns one shared node (groupDmDiv WeakRef) for type-3 channels; unreads() (~749) calls makeIcon() and appends that node to the #sentdms mention badge, which moves it out of the DM-list row. The row loses its icon; when the badge is removed after the mentions are read, the icon goes with it until the list is rebuilt. 1:1 DMs are unaffected (buildstatuspfp builds a new node). Fix: the badge builds its own element.
<!-- SECTION:DESCRIPTION:END -->
