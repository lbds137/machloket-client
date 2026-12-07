---
id: TASK-228
title: Group DM member add/remove does not refresh member-avatar icon
status: Done
assignee: []
created_date: '2026-12-06T21:12:00Z'
updated_date: '2026-12-07T02:46:00Z'
labels:
  - dms
  - ui
dependencies: []
priority: low
ordinal: 159920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: PR #273 Claude Code Review low #4 (pre-existing, user-visible). In src/webpage/direct.ts, Group.addRec and Group.removeRec update this.users and queue the member list, but do not call refreshGroupIcons(), so an icon-less group DM's member-avatar collage in the DM-list row and #sentdms badge stays stale until a CHANNEL_UPDATE or list rebuild. Fix: call refreshGroupIcons() when !this.icon (red-first test).
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #281 (42f5547c, 2026-12-06): Group.addRec/removeRec refresh icon-less group DM member-avatar collages on row and badge; also landed all 3 PR #273 lows (rowIcon.isConnected guard, dropped obsolete groupDmDiv fixture seed, cleared-badge and del() pins).
<!-- SECTION:FINAL_SUMMARY:END -->
