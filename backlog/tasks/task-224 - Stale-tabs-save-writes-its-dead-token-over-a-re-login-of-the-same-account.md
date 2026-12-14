---
id: TASK-224
title: Stale tab's save writes its dead token over a re-login of the same account
status: Done
assignee: []
created_date: '2026-12-06T13:18:00Z'
updated_date: '2026-12-14T11:58:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 155920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-199's design (D8 residuals). After a logout in tab A and a re-login of the same uid (same email + wellknown), a stale tab B still running the dead session saves (READY setters, status, localuserStore) through updateLocal's unconditional write at the present key, replacing the fresh login's record with the dead token; the next boot 401s and forces another login. invalidateAccount already spares the newer record at the 401. User-visible; needs a credential-provenance check on present-key saves (distinguish a sibling's READY token rotation from a foreign re-login).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed in PR #316 (4329834a..6b669e7d, 2026-12-14): added monotonic `mintLoginGen()` / `isNewerLoginRecord()` stamped by `adduser()` and enforced via `isSupersededByNewerLogin()` across `updateLocal()`, `tryUpdateLocalStatus()`, `saveFieldsQuietly()`, `adoptThroughLedgerEntry()`, `adoptMovedInstanceUrls()`, `healInterleavedMove()`, and `persistAccountSwitch()`, preserving same-session sibling READY token rotations and strictly-newer convergence/recovery.
<!-- SECTION:NOTES:END -->
