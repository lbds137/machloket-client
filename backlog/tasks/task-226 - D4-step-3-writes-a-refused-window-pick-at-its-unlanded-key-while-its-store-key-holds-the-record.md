---
id: TASK-226
title: >-
  D4 step 3 writes a refused-window pick at its unlanded key while its store key
  holds the record
status: Done
assignee: []
created_date: '2026-12-06T18:05:00Z'
updated_date: '2026-12-14T11:58:00Z'
labels:
  - bug
  - data
dependencies: []
priority: low
type: bug
ordinal: 157920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Pre-slice-2 finding (surfaced in D8 slice 2 reviews, Claude r3 L3): when a live Specialuser in a refused re-key window (storeKeyUid = A, uid = B) is picked and persisted through persistAccountSwitch D4 step 3 (src/webpage/utils/utils.ts), fresh.users[B] is written while fresh.users[A] remains in the store, leaving a duplicate record for the same account until a later fold/move reconciles them.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed in PR #316 (4329834a..6b669e7d, 2026-12-14): `persistAccountSwitch()` D4 step 3 now deletes `fresh.users[windowKey]` when writing the moved record, clears `storeKeyUid` and calls `syncApiHostCachesAfterMove()` when the write lands.
<!-- SECTION:NOTES:END -->
