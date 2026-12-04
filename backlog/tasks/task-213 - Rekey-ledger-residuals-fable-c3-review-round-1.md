---
id: TASK-213
title: Rekey ledger residuals (fable-c3 review round 1)
status: To Do
assignee: []
created_date: '2026-12-04T20:36:00Z'
labels:
  - rekey
dependencies: []
priority: low
ordinal: 144920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Two ledger-semantics residuals Fable's cluster-3 review named but did not fix (low, tracker lines per finding 7):

1. Mixed-anchor supersession asymmetry (rekeyLedger.ts): an id-bearing insert never supersedes an id-less onward entry — normalisation nulls the insert's token, so the token fallback cannot match; the fold's token fallback could still move the live record onto the dead hop. Comparing against the raw entry.token would close it.
2. Compressed siblings: with {V→Y, X→Y} live, an agreeing insert W→X deletes X→Y but V→Y still names the dead hop Y — the fold from V lands a record at an entry-less key.

Both are narrow; verify reach against real adoption/heal callers before fixing (cluster 4/5 territory, the rekey drain grounding doc).
<!-- SECTION:DESCRIPTION:END -->
