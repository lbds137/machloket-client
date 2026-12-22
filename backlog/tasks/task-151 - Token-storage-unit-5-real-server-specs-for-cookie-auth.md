---
id: TASK-151
title: 'Token storage unit 5: real-server specs for cookie auth'
status: Done
assignee: []
created_date: '2026-11-24T22:40:00Z'
updated_date: '2026-12-22T09:00:02Z'
labels:
  - auth
  - server-joint
  - testing
dependencies:
  - TASK-150
documentation:
  - docs/design/token-storage.md
priority: medium
ordinal: 82920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-136 design unit 5 (docs/design/token-storage.md, Sequence 5): e2e-real specs against a booted instance for login, rotation, migration, logout and the 4004 path, where the server's own rules decide. Medium: units 1, 3 and 4 each ship their own unit and mock-e2e tests; this is the opt-in local tier on top.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
e2e-real/cookie-auth.spec.ts, on an allowlisted origin: login, MFA login, cookie rotation on enabling 2FA, migration of a token login, logout, a session the server ended (any refusal, and the gateway's 4004 alone), and a second account beside the cookie one. The login specs were shown red with the client's cookie opt-in switched off.
<!-- SECTION:FINAL_SUMMARY:END -->
