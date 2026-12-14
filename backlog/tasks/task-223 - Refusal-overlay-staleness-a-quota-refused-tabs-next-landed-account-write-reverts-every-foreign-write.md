---
id: TASK-223
title: >-
  Refusal-overlay staleness: a quota-refused tab's next landed account write
  reverts every foreign write
status: Done
assignee: []
created_date: '2026-12-06T13:18:00Z'
updated_date: '2026-12-14T11:58:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 154920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-199's design (docs/design/account-rekey-convergence.md D8 residuals). readStoredAccounts reads the session overlay first; a tab whose userinfos write was refused (quota) keeps a snapshot overlay, never sees other tabs' writes (removals, tombstones, re-keys, logins), and writeAccounts lands its overlay-derived map whole on the next successful write (settingOverlay.ts writeAccounts clears the overlay on success). Needs a design: re-base the overlay on the fresh raw store at each write, or merge record-scoped.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed in PR #316 (4329834a..6b669e7d, 2026-12-14): added 3-way `rebaseAccountsOverlay()` in `settingOverlay.ts` (isolated `accountsOverlay` + `readAccounts()`), rebased on both `readAccounts()` and `writeAccounts()` with explicit `drop` on site-data wipe/corrupt store, generation- and logout-aware conflict rules, `notePartialAccountsWrite()` base sync, and explicit null-base `sessionStorage` handoff companion key.
<!-- SECTION:NOTES:END -->
