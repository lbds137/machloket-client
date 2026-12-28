---
id: TASK-125
title: Session-only Dialog repeats after an in-app hop that restarts the app
status: Done
assignee: []
created_date: '2026-11-24T16:01:00Z'
updated_date: '2026-12-28T07:52:07Z'
labels:
  - accounts
  - ux
dependencies: []
priority: low
ordinal: 56920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The 'signed in for this session only' Dialog is remembered per page (notifiedThisSession, src/webpage/utils/storage/settingOverlay.ts), and the app's boot shows it whenever it starts a session-only account from a hand-off (src/webpage/index.ts, handedOff && !isAccountStored). So any in-app hop that restarts the app on a session-only account shows it again: the switcher's logout of the current account (pageNav.go('/channels/@me'), utils/switcher.ts:83) or an add-account round trip. Code-read; the login->app hop in e2e/full-storage-login.spec.ts shows the boot notifying after a page change. Product call first: tell once per tab until a reload, or once per account? Then red-first (e2e counting dialogs over two hops). Found in TASK-6's review.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (card audit): Already covered by 555829a4 (TASK-130, PR #499; also 23fac163, 6c989281, f28ca975): ACCOUNT_NOTIFIED_KEY in settingOverlay.ts:13,535-550 persists notified UIDs across navigations, wired at index.ts:156,176, tested in accountStore.test.ts:182-246 and sessionOnlyNavigation.test.ts:337-346,481-490.
<!-- SECTION:NOTES:END -->
