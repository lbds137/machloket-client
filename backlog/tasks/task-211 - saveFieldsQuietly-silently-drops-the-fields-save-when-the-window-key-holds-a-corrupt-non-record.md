---
id: TASK-211
title: >-
  saveFieldsQuietly silently drops the fields save when the window key holds a
  corrupt non-record
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-04T00:25:00Z'
updated_date: '2026-12-04T08:09:27Z'
labels:
  - store
  - bug
dependencies: []
priority: low
ordinal: 142920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Fable rekey-class review (b), 12-03: with storeKeyUid pointing at a key whose stored value is a null (or a truthy non-record), the fallback read fails the !saved truthiness gate (src/webpage/utils/utils.ts:1236) and returns without saving - a refreshed token then rides only in memory and is lost at reload. Not a throw (the null-deref class PR covers those); a silent data-loss face of the same corrupt-store family. Suggested shape: treat a non-record at the window key like the window-closed branch (heal to this.uid), or mark the window key unusable. Priority low; fold candidate for cluster 2's area.
<!-- SECTION:DESCRIPTION:END -->
