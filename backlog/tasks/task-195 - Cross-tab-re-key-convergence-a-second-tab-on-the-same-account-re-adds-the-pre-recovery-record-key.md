---
id: TASK-195
title: >-
  Cross-tab re-key convergence: a second tab on the same account re-adds the
  pre-recovery record key
status: In Progress
assignee: []
created_date: '2026-12-02T19:06:00Z'
updated_date: '2026-12-03T06:20:00Z'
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

SLICE 2 LANDED AS PR #254 (2026-12-03, worktree task195-slice2, commits 8c26a7ad + 63b6724a): D5 fold sweep — foldRekeyedRecords inside getBulkUsers (before host-set rebuild / SW post / instance construction); single-hop folds, four-URL-field identity rewrite, derived-key oscillation guard; arrival rules (incumbent kept on anchor agreement — drafts follow with keep-existing after review round 1, foreign arrivals warn never merge, visited-Set cycle decline, anchor-mismatch prune); cookie-host gate hoisted above both arrivals (auth_mode cookie never crosses api hosts, fails closed when unprovable; token records fold cross-host, flag dropped); identity carry fills vacuums only; no-op = no write; refusal swallowed through saveAccounts; the entry survives its fold; warnUnledgeredAnchorTwins names pre-ledger duplicates once per pair. moveChannelDraftKeys + DRAFT_STORAGE_KEY to utils (M3); snapshot-rekey hook registers post-class-body (boot-fold TDZ); rekeyUsersSnapshot tolerates absent info + skips live un-adopted instances; pruneRekeyOnIdMismatch keeps id-less entries. Red-first throughout; hardened through THREE fable cross-family rounds (R1 BLOCK — null-record boot throw + gate compound + wrong boot mechanism; R2 BLOCK narrow — dead boot pin + forward-chain-stranding cycle rule; R3 SHIP WITH LOWS, polish folded all four) + claude-review round 1 (keep-existing draft mode, three prune-write comments) + round 2 PASS (five lows: three carried to docs/local/carried-lows.md, two batched here). Cloud suite + e2e green on both exact trees (runs task195-s2-8c26a7ad6f-20261203T051103Z and task195-s2-fix1-63b6724a33-20261203T055014Z, push-gate stamps). CodeQL #104 (trusted-domain URLs reaching the designed localStorage blob) dismissed as false positive on the owner's ruling. Slice 3 = D6 + the draft-visibility line (red-first seed in carried-lows); slices 3-6 per the doc's § Phasing.

SLICE 3 LANDED AS PR #255 (2026-12-03, worktree task195-slice3, commit b4b0e31e, merged cd2934ca): D3 storage follower — production-only registration (the design's VITEST gate is undefined in the repo's Vitest browser build; landed as MODE !== "test" with the probe documented in D3; rekeyFollowerRegisteredForTests self-proves), heal pass first (the mover's armed in-memory move, interleave signature only — id or pre-READY token fallback, one heal per move, both-keys-absent = the logout shape no-ops), then the ledger entry pass (converges memory only, writes nothing — the event chain terminates; no-entry warns; anchor mismatch skips silent; derivation/cookie-host/email gates mirror D2). remove() disarms the moves naming the removed uid — the writer tab never sees its own event, so a stale re-add could otherwise re-arm a heal for a logged-out account (cross-family council's BLOCKING find, fixed red-first; its MEDIUM — positive MODE gate — declined: no custom Vite modes exist, grep-verified). Draft-visibility seed landed red-first (the live stale tab's empty-drafts window closed by the convergence; the moved-wins pass becomes a byte-identical no-op). Carried lows: fold writes normalise the ledger map (raw junk scrubs at first fold); loop-analysis window reworded; id-less-entry token prune DECLINED — documented-lingering in D1 with mechanism reasoning (do not re-propose without new evidence). Cloud suite + e2e green on the exact tree (run slice3-b4b0e31e68-20261203T130118Z, push-gate stamp). claude-review PASS with five lows — follow-up PR in flight (spec docs/local/spec-task195-r255-followup.md: heal chained-move guard, entry-pass storeKeyUid, six entry-pass gate pins, two nits). Slice 4 spec written (docs/local/spec-task195-slice4.md).

Found work filed separately: cross-tab removal convergence = TASK-199.
<!-- SECTION:DESCRIPTION:END -->
