---
id: TASK-263
title: >-
  Permission editors: mark a switch someone else changed while it was being
  edited here
status: Done
assignee: []
created_date: '2026-12-22T05:08:39Z'
updated_date: '2026-12-22T14:35:31Z'
labels: []
dependencies: []
priority: low
type: enhancement
ordinal: 193920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Since the permission editors merge on save, a switch both moderators changed keeps this user's unsaved value and the save wins, with nothing on screen saying the stored value moved. Show a short text marker (not colour alone) on such a switch until it is saved or reopened.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A switch edited here whose stored value changes elsewhere shows a text marker
- [x] #2 The marker clears on save and on reopening the entry
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #387. A switch edited here that someone else changes says "Changed elsewhere while you were editing". Own saves do not trigger it; a refused save brings it back. The edit made here still wins on save.
<!-- SECTION:FINAL_SUMMARY:END -->
