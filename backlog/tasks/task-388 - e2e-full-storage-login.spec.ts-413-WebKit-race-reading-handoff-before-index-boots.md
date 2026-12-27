---
id: TASK-388
title: >-
  e2e/full-storage-login.spec.ts:413 WebKit race reading handoff before index
  boots
status: Done
assignee: []
created_date: '2026-12-27T15:56:01Z'
updated_date: '2026-12-27T21:57:15Z'
labels:
  - tests
dependencies: []
priority: low
ordinal: 312960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
1st sighting on PR #522 CI run 52131208291 (2026-12-27) on [webkit-phone] e2e/full-storage-login.spec.ts:376 ('TASK-126: plain same-tab links on 404.html and index.html preserve a session-only account'): immediately after click a[href='/'] and toHaveURL(/\/$/), readHandoff(page) at line 413 returned the unconsumed handoff JSON before index.html's module script ran. Rerun passed. Fix by polling readHandoff(page) (expect.poll) or awaiting page boot before asserting handoff cleared.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: 2nd sighting on PR #524 CI run 52142484803 initial attempt on [webkit-phone] e2e/full-storage-login.spec.ts:413; passed on rerun.

2026-12-27: Merged PR #530 (7d37cb40). Review rounds: 1 (r1 PASS 0M/2L). First cloud run green (task388-c19c66f4e9-20261227T213413Z). Remaining r1 lows logged on TASK-373.
<!-- SECTION:NOTES:END -->
