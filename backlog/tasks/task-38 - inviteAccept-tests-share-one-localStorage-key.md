---
id: TASK-38
title: inviteAccept tests share one localStorage key
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-25T04:47:57Z'
labels:
  - test-robustness
  - deferred
dependencies: []
priority: medium
ordinal: 590
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The /invite page tests set/remove the shared userinfos localStorage key around importing invite.ts; if the Vitest browser runner runs files concurrently (vite.config.js sets no fileParallelism), one file's afterAll could land inside another's setItem/import window. Not verified whether files run concurrently. Trigger: any flake in those files — check runner concurrency first, then per-file distinct keys or fileParallelism:false.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Trigger met, 2026-12-24 04:42Z: the in-run retest of cloud suite t334-a66bfc624c-20261224T043229Z had 2 failed / 4225 passed, both in utils/accountSave.test.ts (the 'fallback account-fields save is also refused' and 'leaves the account absent' cases). The unexpected warning names me@old.test at https://old.test as also holding the credential. That account is swRefreshAccount.test.ts's, and both files use the token 'old-token', so one file read the other's userinfos. Inferred from that: files run at the same time in one origin (vite.config.js still sets no fileParallelism); not reproduced locally. The scope is therefore wider than the invite tests: every file that writes userinfos. Smallest step: give accountSave.test.ts and swRefreshAccount.test.ts tokens of their own. Real fix: separate storage per file, or fileParallelism:false after measuring its cost.

Closed 2026-12-25 in PR #463 (merged ebeecad1): src/webpage/test/setup.ts now clears both localStorage and sessionStorage once per file iframe via clearStorageOnce guarded by Symbol.for("machloket.test.storageCleared") on globalThis, swRefreshAccount.test.ts snapshots/restores userinfos around its mutate test, and src/webpage/test/setup.test.ts pins the isolation and idempotence contract. Recorded 5 PR #463 review lows on TASK-350.
<!-- SECTION:NOTES:END -->
