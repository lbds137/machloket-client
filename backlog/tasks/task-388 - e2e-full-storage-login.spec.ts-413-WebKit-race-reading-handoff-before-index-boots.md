---
id: TASK-388
title: >-
  e2e/full-storage-login.spec.ts:413 WebKit race reading handoff before index
  boots
status: In Progress
assignee: []
created_date: '2026-12-27T15:56:01Z'
updated_date: '2026-12-27T21:13:49Z'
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
<!-- SECTION:NOTES:END -->
