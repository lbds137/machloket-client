---
id: TASK-195
title: >-
  Cross-tab re-key convergence: a second tab on the same account re-adds the
  pre-recovery record key
status: In Progress
assignee: []
created_date: '2026-12-02T19:06:00Z'
updated_date: '2026-12-03T01:08:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 126920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-195 (backlog, created 2026-12-02): "Needs a cross-tab convergence design (a storage-event follower or a boot-time rekey sweep like rekeyStoredUsers) rather than a point fix." In-tab form: "the same convergence design should walk `liveSpecialUsers` … or the boot sweep should cover it."

DESIGN DONE AND MERGED (2026-12-02/03): docs/design/account-rekey-convergence.md (Accepted, council-reviewed, then hardened through FIVE landed-review rounds — all findings adopted; § Review record in the doc). PR #252 merged as dd75caa9. Round-5 lows (all wording/precision) carried to the slice PRs per docs/local/carried-lows.md — fold them into slices 1-3 as listed there. Next: implementation slices 1-6 per the doc's § Phasing (slice 1: ledger + guard, red-first).

Found work filed separately: cross-tab removal convergence = TASK-199.
<!-- SECTION:DESCRIPTION:END -->
