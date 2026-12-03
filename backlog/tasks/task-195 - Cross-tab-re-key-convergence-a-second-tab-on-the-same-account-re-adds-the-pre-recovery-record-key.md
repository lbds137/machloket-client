---
id: TASK-195
title: >-
  Cross-tab re-key convergence: a second tab on the same account re-adds the
  pre-recovery record key
status: In Progress
assignee: []
created_date: '2026-12-02T19:06:00Z'
updated_date: '2026-12-03T03:03:00Z'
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

DESIGN DONE AND MERGED (2026-12-02/03): docs/design/account-rekey-convergence.md (Accepted, council-reviewed, then hardened through FIVE landed-review rounds — all findings adopted; § Review record in the doc). PR #252 merged as dd75caa9. Round-5 lows (all wording/precision) carried to the slice PRs per docs/local/carried-lows.md — the three slice-1 lows are folded in PR #253.

SLICE 1 LANDED AS PR #253 (2026-12-03, worktree task195-slice1, commit 0aedba1b): D1 ledger (rekeyLedger.ts: atomic insert, wholesale compression, move-back self-loop deletion, cap-16 eviction, removal pruning, L1 token hygiene, id-anchored matching with pre-READY token fallback) + D2 guard (updateLocal convergence with three skips — dead payload never converges, cookie-mode never crosses api hosts, derivation predicate must agree with `to` — refusal heal via saveFieldsQuietly, ambiguity warns only, removal semantics untouched) + adoption records the entry (authCookie carried into vacuums only) + cookie conversion clears entry tokens and announces every own uid. Red-first throughout, pins mutation-witnessed where post-fix; arbiter accountSave.test.ts untouched-green; hardened through FOUR fable cross-family review rounds (1-3 BLOCK, 4 SHIP) + a polish pass folding the fourth round's one in-diff low; cloud suite + e2e green on the exact tree (run task195-slice1-0aedba1b01-20261203T025217Z, push-gate stamp). Findings 3/5 filed separately (TASK-200, TASK-199). Next: slices 2-6 per the doc's § Phasing (slice 2 wires pruneRekeyOnIdMismatch — fold sweep).

Found work filed separately: cross-tab removal convergence = TASK-199.
<!-- SECTION:DESCRIPTION:END -->
