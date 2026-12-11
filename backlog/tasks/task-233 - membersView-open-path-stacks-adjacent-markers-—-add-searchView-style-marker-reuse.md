---
id: TASK-233
title: >-
  membersView open path stacks adjacent markers — add searchView-style marker
  reuse
status: To Do
assignee: []
created_date: '2026-12-11T08:13:00Z'
labels: []
dependencies: []
priority: low
ordinal: 164920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #297 gave consumeMembersPop the chained-marker skip as a BACKSTOP, but the open path (src/webpage/utils/membersView.ts:33) still pushes a marker unconditionally: reopening the members view while a stale marker is current stacks two adjacent marker entries in history. searchView avoids the adjacency at the source by REUSING a stale marker (replaceState when the current entry is already ours) and keeps its chained skip only as a backstop. Give membersView's open path the same reuse: when backEntryIsOurs() is already true at setMembersOpen(true), replaceState the existing marker instead of pushing a second one. Reviewer note on PR #297 (finding 3, non-blocking): behavior is correct today (no dead press), the cost is history piling up.
<!-- SECTION:DESCRIPTION:END -->
