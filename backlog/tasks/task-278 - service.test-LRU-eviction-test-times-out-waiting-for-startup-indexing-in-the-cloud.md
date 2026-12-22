---
id: TASK-278
title: >-
  service.test LRU eviction test times out waiting for startup indexing in the
  cloud
status: To Do
assignee: []
created_date: '2026-12-22T17:26:38Z'
labels:
  - tests
dependencies: []
priority: medium
type: bug
ordinal: 202960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The test 'opaque onFetch puts past the cap evict LRU via in-memory index without rescanning the cache (TASK-14)' in src/webpage/service.test.ts timed out twice in cloud runs on 2026-12-22, at 5015 ms and 5033 ms, both at the wait 'startup finished indexing and pruned orphan'. Other runs the same day were green, and the second failing branch touched neither service.ts nor the test. A red run holds up a PR. Cause unknown. Not TASK-258's QuotaExceededError. The until() helper takes a diagnose callback this wait does not use, so a failure says nothing about how far indexing got.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The cause is found with evidence from a failing run or a reproduction, not by raising the timeout alone
- [ ] #2 A failure of this wait reports the stored entry count and whether the orphan is still there
<!-- AC:END -->
