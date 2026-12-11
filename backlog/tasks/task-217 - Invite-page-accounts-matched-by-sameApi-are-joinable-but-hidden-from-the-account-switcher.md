---
id: TASK-217
title: >-
  Invite page: accounts matched by sameApi are joinable but hidden from the
  account switcher
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-11T06:37:00Z'
labels:
  - invites
  - accounts
dependencies: []
priority: low
ordinal: 148920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

invite.ts fills joinable via sameInstance(wellknown) and, when empty, a sameApi(user.serverurls.api, out.api) fallback (~58-69), so the button reads 'Accept invite'. showAccounts' AccountSwitcher filter (~153-157) checks only sameInstance(user.serverurls.wellknown, well), so an account matched through the API (link names the API host or an alternate domain) is not offered: only login/create. oauth2/auth.ts lists joinable directly. Fix: one shared predicate for both (sameInstance || sameApi against the resolved api). Related: TASK-61 (e) sameApi normalisation.
<!-- SECTION:DESCRIPTION:END -->
