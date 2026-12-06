---
id: TASK-216
title: Group DM mention badge takes the group's icon out of its DM-list row
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-06T21:12:00Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed 2026-12-06 via PR #273 (merged 96bf021c): Group.makeIcon builds a fresh .groupDmDiv per mount, createguildHTML/unreads track separate row/badge WeakRefs, and updateChannel refreshes both live icons via refreshGroupIcons.
<!-- SECTION:NOTES:END -->
