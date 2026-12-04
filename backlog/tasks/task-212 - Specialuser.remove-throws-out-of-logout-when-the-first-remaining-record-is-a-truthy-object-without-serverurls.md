---
id: TASK-212
title: >-
  Specialuser.remove throws out of logout when the first remaining record is a
  truthy object without serverurls
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-04T00:25:00Z'
updated_date: '2026-12-04T08:09:28Z'
labels:
  - store
  - bug
dependencies: []
priority: low
ordinal: 143920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Fable rekey-class review (b), 12-03: remove()'s currentuser re-derivation constructs Specialuser from the first remaining stored record (src/webpage/utils/utils.ts:900-902) - a truthy object lacking serverurls (junk shape, NOT the null shape the null-deref class PR covers) throws out of logout. Fold with cluster 2 (rekeyStoredUsers internals, same file area). Priority low.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #261 review r1 (claude-review PASS, 12-04) added a second surface for this junk-object class: refreshWellKnownsAndRekey (src/webpage/localuser.ts ~:195/:219) guards null and primitives only — a truthy object without serverurls (e.g. {}) passes typeof === "object" and throws at firstRecord.serverurls.value inside the Promise.all, failing the whole refresh. Carried in docs/local/carried-lows.md for the next rekey-area PR: narrow the "(or shapeless)" wording or extend the guard.
<!-- SECTION:NOTES:END -->
