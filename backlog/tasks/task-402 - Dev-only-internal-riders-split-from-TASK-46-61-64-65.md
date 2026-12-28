---
id: TASK-402
title: Dev-only internal riders (split from TASK-46, 61, 64, 65)
status: To Do
assignee: []
created_date: '2026-12-28T10:21:57Z'
labels:
  - chore
dependencies: []
priority: low
type: chore
ordinal: 326960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Non-user-visible dev/test riders consolidated from closed TASK-46, TASK-61, TASK-64, and TASK-65 (PR #543, 9beeebd5):

- From TASK-65: extra genOnboard GET; templatePage.test.ts:68-73 saved !== null; focus() .catch(); composerRestore.test.ts:151-169 strip assert; file-picker mid-reconnect edge case; createguildHTML drag listeners; backup-codes spec riders; Form first try omitting cached MFA token; wave-2 test riders.
- From TASK-64: 2 bare .json() at channel.ts:1178 and 5243; forumSearch .catch().
- From TASK-61: (g) instancefetch awaits I18n.done (trigger: I18n error-path fix).
- From TASK-46: (d) detached scroller 100ms poll; (g) refused first send topid reset.
<!-- SECTION:DESCRIPTION:END -->
