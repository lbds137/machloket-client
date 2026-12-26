---
id: TASK-364
title: 'Review lows: pending logouts and account storage (PR #498)'
status: To Do
assignee: []
created_date: '2026-12-26T20:56:08Z'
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
