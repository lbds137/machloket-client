---
id: TASK-66
title: Full-storage rider pack
status: Done
assignee: []
created_date: '2026-11-19T22:21:00Z'
updated_date: '2026-12-14T11:58:00Z'
labels:
  - store
  - deferred
dependencies: []
priority: medium
ordinal: 890
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
- Up to 3 serialise passes per refused proxySave set.
- setPreferences non-boot caller never clears an overlay entry.
- Multi-tab overlay copy on refused writeAccounts.
- Legacy userinfos.preferences.volume 75 never removed.
- Signed-out boot on a full store -> getBulkInfo null at login.
- proxySave rollback leaves a hole on refused array push.
- The e2e isNetwork exemption covers any load error.
- i18n module-load write on a full store (dead in practice).
- Near-full store: a kept small perminfo value rides in every later account save, so a READY auth_token refresh is never persisted -> next reload starts from a stale token (retry once without the session-only small values, or give the token its own minimal write). Trigger: any stale-token report.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed in PR #316 (4329834a..6b669e7d, 2026-12-14):
- `proxySave()` snapshots/restores account overlay around failed writes (eliminating the 3rd serialise/setItem pass) and tracks `rolledBackArrayLength` to prevent trailing holes on refused `Array.prototype.push`.
- `setPreferences()` clears/updates the `"userPreferences"` overlay on landed vs refused writes.
- Multi-tab overlay staleness solved by TASK-223 3-way rebase in `settingOverlay.ts`.
- `migrateOldPreferences()` deletes legacy `userinfos.preferences.volume` once persisted/redundant and calls `notePartialAccountsWrite()`.
- `getBulkInfo()` warns only when `raw !== null` (silent on absent store).
- `e2e/full-storage-boot.spec.ts` `isNetwork` filter tightened to HTTP 404 resource failures.
- Confirmed i18n module-load write dead in practice and READY token minimal-write fallback already shipped via `saveFieldsQuietly()`.
<!-- SECTION:NOTES:END -->
