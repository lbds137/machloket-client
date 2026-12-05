---
id: TASK-200
title: 'Re-key ledger: forward-chain compression gap (X→Y survives an insert of W→X)'
status: Done
assignee: []
created_date: '2026-12-03T02:53:00Z'
updated_date: '2026-12-05T02:29:00Z'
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

Slice-2 fold notes (12-03, PR #254 review): (1) the fold sweep walks forward chains at read time, so which end of a chain is live is this task's question to settle — a chain's far end can be the stale hop in this task's own scenario. (2) insertRekey can return a real two-cycle (witnessed at API level: C→A, B→C, A→B yields C→B, B→C, A→B; whether real moves produce that sequence is not established, and the fold-on-cycle path was not run) — the candidate close above removes it by trace, not run. The fold declines cycles on a visited-Set walk, so the shipped behaviour is safe either way. (3) the twin warn's "no ledger entry" wording is inaccurate for records linked by a multi-hop chain rather than a single entry, and the twin skip checks one hop only (code-reading only; PR #254 review round 2, finding 5).
<!-- SECTION:DESCRIPTION:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-12-05T02:29:00Z

---

Closed by PR #263 (merge 9539ec0f, 12-05): insert-time supersession per the D1 amendment (agreeing-anchor delete, batchKeys opt-out, witnessed-cycle pin, forward-chain skip); 7 pre-PR review rounds, round 7 CONVERGED, cloud-green on the exact tree. Carried lows from the merge review ride docs/local/carried-lows.md.

---
<!-- COMMENTS:END -->
