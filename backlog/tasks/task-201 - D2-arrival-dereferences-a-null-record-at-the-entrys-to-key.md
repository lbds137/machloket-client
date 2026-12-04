---
id: TASK-201
title: D2 arrival dereferences a null record at the entry's to-key
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-03T06:20:00Z'
updated_date: '2026-12-04T00:04:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 132920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The D2 save-path convergence (updateLocal) reads atTarget.email at src/webpage/utils/utils.ts:866 without a null guard on the to-key record. A null record at the to-key (the corrupt-store shape slice 2's F1 fixed at READ time — the fold skips null records without removing them) throws inside updateLocal. Slice-1 code (PR #253); found read-not-run in slice-2 review round 1's F1 neighbourhood, filed from the merge commit's code. Fix shape: guard atTarget like the fold's F1 shape guard, decline the convergence through the existing warn class; pin red-first (seed a null record at the entry's to-key, watch the save throw, then the guard decline).
<!-- SECTION:DESCRIPTION:END -->
