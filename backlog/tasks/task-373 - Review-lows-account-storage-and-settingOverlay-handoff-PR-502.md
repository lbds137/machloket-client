---
id: TASK-373
title: 'Review lows: account storage and settingOverlay handoff (PR #502)'
status: Done
assignee: []
created_date: '2026-12-27T04:07:10Z'
updated_date: '2026-12-28T06:29:43Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (PR #530 TASK-388 r1 PASS 0M/2L, merged 7d37cb40): (1) document the 'poll readHandoff before readLiveOverlay' ordering invariant on the readLiveOverlay helper in e2e/full-storage-login.spec.ts (not only inline in TASK-126); (2) extract the duplicated APP_RELOAD_KEY sessionStorage read into a readAppReload helper beside markAppReload.

2026-12-27 (PR #534, r1 PASS 0M/4L, 44382191): (1) translatewiki locales cs/es/fr/nl still carry dead login.explorerNotice (translatewiki-managed, leave unless synced); (2) narrow launchBranding.test.ts DOM checks beyond broad /explorer/i and div.verify count; (3) update navigationGuard.test.ts:108 comment to name pageNav.reloadPage; (4) optional comment next to ACCOUNT_HANDOFF_KEY/APP_RELOAD_KEY noting update reloads cross app versions so reader must fail safe on format changes.

2026-12-28: Shipped in PR #540 (9286ab3c; 52145557). Dead translatewiki login.explorerNotice moved to TASK-396 (Deferred).
<!-- SECTION:NOTES:END -->
