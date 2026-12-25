---
id: TASK-233
title: >-
  membersView open path stacks adjacent markers — add searchView-style marker
  reuse
status: Done
assignee: []
created_date: '2026-12-11T08:13:00Z'
updated_date: '2026-12-25T05:52:14Z'
labels: []
dependencies: []
priority: low
ordinal: 164920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #297 gave consumeMembersPop the chained-marker skip as a BACKSTOP, but the open path (src/webpage/utils/membersView.ts:33) still pushes a marker unconditionally: reopening the members view while a stale marker is current stacks two adjacent marker entries in history. searchView avoids the adjacency at the source by REUSING a stale marker (replaceState when the current entry is already ours) and keeps its chained skip only as a backstop. Give membersView's open path the same reuse: when backEntryIsOurs() is already true at setMembersOpen(true), replaceState the existing marker instead of pushing a second one. Reviewer note on PR #297 (finding 3, non-blocking): behavior is correct today (no dead press), the cost is history piling up.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Review leftovers that belong to this task (read against the code 2026-12-17, still open then):
- L023.1 members view: Tighten the chained-marker pin: assert navStates has length 1 and landed exactly on 'chain-base'. [src/webpage/utils/membersView.test.ts:339-357 — the adjacent-markers backstop test asserts only that navStates[0] is not a marker; no toHaveLength(1) and no exact nav === 'chain-base' landing (the sibling test at ...]
- L024.1 members view: Reword the comment to the real reason: history outlives the DOM, close so the marker doesn't sit under the later landing tests. [src/webpage/utils/membersView.test.ts:383-386 — the empty-member-panel comment still says 'a marker stacked under another marker falls through the single-shot skip (TASK-187)', stale now that the chained skip exists ...]

Shipped in PR #467 (merged 8d2bcc25): reused stale membersView history marker via replaceState in setMembersOpen(true) (src/webpage/utils/membersView.ts:56-60), updated consumeMembersPop comment, and folded L023.1 and L024.1 in membersView.test.ts.
<!-- SECTION:NOTES:END -->
