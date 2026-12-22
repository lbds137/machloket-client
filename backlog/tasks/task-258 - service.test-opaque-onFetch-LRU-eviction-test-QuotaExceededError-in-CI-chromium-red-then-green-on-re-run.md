---
id: TASK-258
title: >-
  service.test opaque-onFetch LRU eviction test: QuotaExceededError in CI
  chromium, red then green on re-run
status: Done
assignee: []
created_date: '2026-12-21T22:12:00Z'
updated_date: '2026-12-22T04:39:53Z'
labels:
  - test-flake
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First sighting 2026-12-21 on the `unit` job of the CI workflow, run 50910092616 attempt 1, on a PR that changed only `.github/workflows/claude-code-review.yml` (so the code under test was identical to main). Vitest summary: 1 failed / 3568 passed (3569), 1 failed file of 320.

The failing test: `chromium service.test.ts > opaque onFetch puts past the cap evict LRU via in-memory index without rescanning the cache (TASK-14)`. The error is `QuotaExceededError: Quota exceeded.` (a browser storage quota, not a timeout), with a failure screenshot under `src/webpage/.vitest/attachments/failure-screenshots/service.test.ts/`. The `gate` job then failed with `unit=failure, e2e=success`.

The same run, attempt 2 (`gh run rerun --failed`), passed. Main's three CI runs before it were green (checked 2026-12-21). So this is one sighting, not a reproduction.

Not known: whether the quota is the CI runner's origin quota being consumed by earlier tests in the same Chromium profile (compare TASK-248, which found tests skipping `clearAllCaches` in a finally), or a test that writes past a quota it assumes is larger. Both are hypotheses, not checked.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Read the test and the quota it can hit (`QuotaExceededError` from the Cache API or `localStorage`) and name which one threw, from the failure's stack in a rerun that reproduces it.
- [x] #2 Fix the cause (clean caches in a finally, or size the test's writes under the quota) or record why it is accepted, with a second sighting count.
- [x] #3 Related cards checked first: TASK-14 (the test's origin), TASK-248 (cache cleanup in finally), TASK-71 and TASK-253 (the same file's timeouts under full-suite load).
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Filed by Deck Platform B at Deck's request (2026-12-21). Promote on a second red of this test in a full CI run.

Promoted 2026-12-21 on repeat reds. Same QuotaExceededError in two more full-suite runs that day: PR #321's unit job (the opaque onFetch LRU test, 1 failed / 3568 passed) and a cloud suite run on c47ffd56 (a DIFFERENT test, 'startup CDN eviction bounds opaque CDN entries by a quota-derived working-set cap', 1 failed / 3640 passed). So the cause is shared, not one test's.

Read, not reproduced: both tests bulk-put opaque responses into the cdn cache, sized by expectedOpaqueCap() from navigator.storage.estimate().quota at 7 MB each. Both already call clearAllCaches first and in a finally, so a missing cleanup in these two is not it. Hypothesis: the reported quota is larger than the enforced one, or space from earlier deleted caches is not reclaimed in time. Check first: log estimate() (quota and usage) right before the puts and at the throw. If the reported quota is wrong, the worker's own cap in service.ts (same formula) is wrong for real users too.

Shipped in PR #373 (9573db33), 2026-12-21. The Cache API put threw, by elimination: both tests bulk-put opaque responses; the failure logs carried no stack. Cause is likely, NOT reproduced: Chromium pads each opaque response by a random 0-14.8 MB, clones share it, and the tests stored 64-67 clones of one response (up to ~990 MB) against an enforced limit of roughly 890-1030 MB, while estimate() reports ~10 GB. 23 heavy fills on one machine all fit. Fix: the tests clone a response measured at 3 MB or less. The worker cap in service.ts is unchanged: its comment already sizes 64 entries for the lower enforced limit. The LRU test had also stopped checking recency (its sentinel fetch evicted the entry it touches); fixed, and it fails with recency tracking broken. Related cards: TASK-248 cleanup is in place in both tests, so not the cause. Reopen on another QuotaExceededError in service.test.ts; first suspect then is a lagging estimate() reading (carried low L231).

AC #1 left unticked on purpose: no rerun reproduced the failure, so the throwing call is inferred, not read from a stack.
<!-- SECTION:NOTES:END -->
