---
id: TASK-204
title: >-
  Chained re-key moves plus a stale bulk write leave nothing to heal (double-arm
  spend)
status: Done
assignee: []
created_date: '2026-12-03T13:54:00Z'
updated_date: '2026-12-05T02:29:00Z'
labels:
  - bug
  - rekey
dependencies: []
priority: low
ordinal: 135920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found by the fable review of the PR #255 follow-up (L2's related gap; code-reading, not runtime). Shape: one tab re-keys twice — O→N lands and arms, N→M lands and arms — then a realistic stale bulk write from another tab leaves O present with N and M both gone. A foreign event spends BOTH armed moves (O→N by the chained-move bail, N→M by the removal shape), nothing heals, and the mover's next save re-adds the account at M beside O — a duplicate. Not the follow-up's bug (its bail replaced a worse pre-fix heal); a design gap in the slice-3 memory model for chained moves under bulk-write interleaves. Fix belongs with the convergence family — design doc docs/design/account-rekey-convergence.md D3's memory rules; likely needs the heal pass to treat a two-arm map entry pair as one chain (spend O→N only when N→M's disposition is known) or D2's save-path guard to reconcile the re-add. File the outcome back into the design doc's residual list (D7-adjacent).
<!-- SECTION:DESCRIPTION:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-12-05T02:29:00Z

---

Closed by PR #263 (merge 9539ec0f, 12-05): heal-pass chain composition (components over deref-equal links, sink-first decision, per-heal re-read, deliberate-return gate with rekeyPositiveIdMismatch decline); owner ruling 12-04 kept the stay-armed rule as-is; 7 review rounds, round 7 CONVERGED.

---
<!-- COMMENTS:END -->
