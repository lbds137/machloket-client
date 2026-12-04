---
id: TASK-212
title: >-
  Specialuser.remove throws out of logout when the first remaining record is a
  truthy object without serverurls
status: To Do
assignee: []
created_date: '2026-12-04T00:25:00Z'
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
