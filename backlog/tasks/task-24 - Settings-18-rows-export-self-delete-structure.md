---
id: TASK-24
title: 'Settings 18+ rows: export + self-delete structure'
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-27T07:03:15Z'
labels:
  - settings
  - server-bounded
dependencies: []
priority: medium
ordinal: 430
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Data-export (harvest-style) + self-delete UI + Account-Status-like rows build into the settings redesign's privacy/data section. Owner ranking ruling 10-25: structure now, server wiring waits on the ping.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Verified data export (downloadData/exportUserData) and self-delete UI (dataDeletion -> deleteAccount) already shipped in 8ae07442. Remaining Account-Status rows wait on the server ping (paired with TASK-23 S5 LOCKED/restricted sessions). Deferred trigger: server ping defining the Account Status / restricted-session contract.
<!-- SECTION:NOTES:END -->
