---
id: TASK-232
title: >-
  Malformed server favourites entry blocks syncing on every merge - drop or
  ignore entries that fail to parse during the merge
status: In Progress
assignee: []
created_date: '2026-12-11T02:53:00Z'
updated_date: '2026-12-13T15:37:00Z'
labels: []
dependencies: []
priority: high
ordinal: 163920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #289 review (round 3, low): BigInt("bad") in mixNewOldNetwork now fails safely after the #289 restructure, but it fails on EVERY sync for an instance whose server copy carries one malformed entry - the merge throws, startSync reports not-synced, and saveNetwork keeps persisting a local-only delta forever. Hardening: drop or ignore the unparseable entry during the merge (log it) so one bad server row degrades that section only, instead of blocking the whole favourites sync. Crash/display-class; input arrives from the Spacebar server.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #301 open (commit 3aa534e0, cloud-test green task232-green-3aa534e0fc-20261213T152228Z).
<!-- SECTION:NOTES:END -->
