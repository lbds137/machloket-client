---
id: TASK-213
title: Rekey ledger residuals (fable-c3 review round 1)
status: Deferred
assignee: []
created_date: '2026-12-04T20:36:00Z'
updated_date: '2026-12-28T14:36:54Z'
labels:
  - rekey
dependencies: []
priority: low
ordinal: 144920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: real caller/test hits one of the 3 shapes or next insertRekey refactor.

Two ledger-semantics residuals Fable's cluster-3 review named but did not fix (low, tracker lines per review round 1 finding 7):

1. Mixed-anchor supersession asymmetry (rekeyLedger.ts): an id-bearing insert never supersedes an id-less onward entry — rekeyAnchorFieldsMatch returns on the id branch BEFORE any token fallback (round 3 correction: the original "compare against the raw entry.token" wording cannot ride that function), so closing it needs an explicit id-less-onward token compare in the supersession path; until then the fold's token fallback could still move the live record onto the dead hop.
2. Compressed siblings: with {V→Y, X→Y} live, an agreeing insert W→X compresses (and a batch insert leaves) X→Y, but V→Y still names the dead hop Y — the fold from V lands a record at an entry-less key (transient: the next fold read collapses the chain; review 3 confirmed the transient reading).
3. Same-id sibling swap (review 4, finding 6, informational): a batch moving an account W↔X both ways in one snapshot leaves the transient 2-cycle {W→X, X→W} — the fold declines it loudly once, and the first live save collapses it to a single entry (stable across three saves in the probe). Identical on round-2 sources; no action this branch — folded here so the shape is tracked when cluster 4/5 touches insertRekey.

Both are narrow; verify reach against real adoption/heal callers before fixing (cluster 4/5 territory, the rekey drain grounding doc).
<!-- SECTION:DESCRIPTION:END -->
