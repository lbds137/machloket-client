---
id: TASK-373
title: 'Review lows: account storage and settingOverlay handoff (PR #502)'
status: To Do
assignee: []
created_date: '2026-12-27T04:07:10Z'
labels:
  - review-lows
  - accounts
dependencies: []
priority: low
type: chore
ordinal: 297960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #502 (TASK-364) claude-review round 1 (PASS, 0M/5L):

- Keep syncPendingHandoff (src/webpage/utils/storage/settingOverlay.ts) from re-arming the cleanup timer for a carry written by onPageHide (e.g. carryFromPageHide flag), or document why it is safe.
- Add fake-timer tests in src/webpage/utils/sessionOnlyNavigation.test.ts covering: (a) a rebase via syncPendingHandoff re-arms the timer without the old timer clearing the new carry, and (b) onPageHide leaves vi.getTimerCount() === 0.
- In docs/design/token-storage.md, note that an older build writing userinfos back after silently dropping object-shaped pendingLogouts erases those entries permanently (rolling forward again does not recover them).
- (Placement note) Consider reusing isSafeKey in src/webpage/utils/removalLedger.ts:31 (currently checks only __proto__).
<!-- SECTION:DESCRIPTION:END -->
