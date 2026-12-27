---
id: TASK-364
title: 'Review lows: pending logouts and account storage (PR #498)'
status: Done
assignee: []
created_date: '2026-12-26T20:56:08Z'
updated_date: '2026-12-27T04:07:12Z'
labels:
  - review-lows
  - accounts
dependencies: []
priority: low
type: chore
ordinal: 288960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (PR #498, all verified open on main):

- Document (or mitigate) older builds silently dropping object-shaped pendingLogouts during a deploy/rollback in docs/design/token-storage.md.
- Comment the legacy-base merge case in src/webpage/utils/storage/accountsRebase.ts (mergePendingLogouts3Way) where a new orphan can take an upgraded side's attempt count.
- Rename the 're-populates cookieModeHosts...' test in src/webpage/cookieLogin.test.ts and update its comment (second half clears :3002 via slotHasCookieAccount, not a cap).
- Import PENDING_LOGOUT_MAX_ATTEMPTS / PENDING_LOGOUT_MAX_AGE_MS in tests (src/webpage/cookieLogin.test.ts) or stop exporting them from src/webpage/utils/utils.ts.
- Export isSafeKey from src/webpage/utils/storage/accountsRebase.ts and reuse it in validPendingLogouts (src/webpage/utils/utils.ts) instead of duplicating the inline key check.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26 (PR #499, TASK-130 round-3 review lows):
- Widen HANDOFF_TTL_MS JSDoc ruling text in src/webpage/utils/storage/settingOverlay.ts to cover returning by link as well as by Back after >10 s off-app.
- Note in HANDOFF_TTL_MS JSDoc that tokens written by pagehide stay in on-disk session-restore data after tab close (until restored or cleared).
- Comment on, or clear, a hand-off left at rest after a pageNav.go that does not unload (fragment-only URL, 204/download, cancelled beforeunload).
- Consider a backlog note for tab discard (freeze) losing session-only accounts on pages other than /channels.
- resetSettingOverlayForTests skips ACCOUNT_HANDOFF_AT_KEY (note: tests call pageNav.go -> resetSettingOverlayForTests -> loadAccountHandoff, so clearing AT/HANDOFF keys there breaks simulated navigation; fix via separate helper or explicit reset in tests).
- Mock performance.timeOrigin explicitly in sessionOnlyNavigation.test.ts TTL unit test (currently relies on real timeOrigin > mocked 2023 Date.now).
- Add persisted-pageshow unit tests for a stamped fresh non-own hand-off (adopted) and a stamped stale non-own hand-off (dropped).

2026-12-26: Shipped in PR #502 (merged f28ca975). Part A (PR #498 lows) and Part B (PR #499 lows) all landed; tab discard/freeze note filed as a new Low accounts card; PR #502 review lows (PASS, 0M/5L) logged on new accounts review-lows card and TASK-369.
<!-- SECTION:NOTES:END -->
