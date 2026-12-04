---
id: TASK-207
title: adoption's replaced.token read throws on a null record at the target key
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-03T18:07:00Z'
updated_date: '2026-12-04T00:04:00Z'
labels:
  - store
dependencies: []
priority: low
ordinal: 138920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fable slice-5 review finding 7 (docs/local/review-slice5.log): adoptMovedInstanceUrls' stale-duplicate warn reads replaced.token under a replaced !== undefined guard (utils.ts, the duplicate-replace block) — a store holding null at the adoption target key makes replaced === null, which passes the guard and throws a TypeError out of adoption. Pre-existing (predates slice 5); hostile-store crash-class hardening, so trackable here. Sibling of TASK-201 (the same class in D2's atTarget.email deref): a fix for either should grep the class — null record at a key deref'd behind !== undefined. Severity low. Filed 12-03.
<!-- SECTION:DESCRIPTION:END -->
