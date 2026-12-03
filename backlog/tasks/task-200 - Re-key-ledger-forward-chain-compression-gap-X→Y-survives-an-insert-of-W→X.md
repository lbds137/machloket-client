---
id: TASK-200
title: 'Re-key ledger: forward-chain compression gap (X→Y survives an insert of W→X)'
status: To Do
assignee: []
created_date: '2026-12-03T02:53:00Z'
labels:
  - bug
  - data
dependencies: []
priority: low
ordinal: 131920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-195 slice-1 review (fable round 1, finding 3 — a design gap, not an implementer miss). D1's chain compression (docs/design/account-rekey-convergence.md) rewrites only back-pointers: entries whose `to` is the inserted from-key. With X→Y existing, inserting W→X leaves X→Y live; the record now sitting at X matches X→Y by id, so its next save re-keys onto Y — a possibly dead hop. Self-heals after one oscillation through recovery; needs one account across three wellknowns to reach. Candidate close: drop `entries[entry.to]` on an anchor-agreeing insert. That is a D1 ledger-semantics amendment (the accepted design's compression text names back-pointers only), so it needs a deliberate design-doc amendment, not a drive-by fix. Filed from the slice-1 branch's review rounds (worktree task195-slice1).
<!-- SECTION:DESCRIPTION:END -->
