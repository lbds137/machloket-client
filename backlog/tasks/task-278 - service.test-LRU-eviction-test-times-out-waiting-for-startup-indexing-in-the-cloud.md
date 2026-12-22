---
id: TASK-278
title: >-
  service.test LRU eviction test times out waiting for startup indexing in the
  cloud
status: Done
assignee: []
created_date: '2026-12-22T17:26:38Z'
updated_date: '2026-12-22T18:02:22Z'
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
- [x] #1 The cause is found with evidence from a failing run or a reproduction, not by raising the timeout alone
- [x] #2 A failure of this wait reports the stored entry count and whether the orphan is still there
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #391 (4d65a89e), 2026-12-22, test-only. Cause: an unregistered service worker lives on until its pending work is done, so the previous test's worker wrote its batched /save 250 ms after its last CDN put, over what this test had seeded. Reproduced by a cloud probe: 21 of 21 runs when the next test seeded within 225 ms, 0 of 15 from 250 ms up. The two original failures printed no /save contents, so their link to this overwrite is inferred. Fix: teardown clears the worker's CDN state and waits for it before unregistering. The regression test failed 3 of 3 without the fix and passed 8 of 8 with it. The startup waits now report the entry count, whether the orphan is still there, and keys the test never seeded. Review lows L306 to L309 are carried.
<!-- SECTION:NOTES:END -->
