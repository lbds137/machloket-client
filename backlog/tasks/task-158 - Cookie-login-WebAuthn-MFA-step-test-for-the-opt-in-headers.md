---
id: TASK-158
title: 'Cookie login: WebAuthn MFA step test for the opt-in headers'
status: Done
assignee: []
created_date: '2026-11-25T20:24:00Z'
updated_date: '2026-12-07T00:38:00Z'
labels:
  - testing
  - auth
dependencies: []
priority: low
ordinal: 89920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-149 review: the opt-in and CSRF headers are spread into both MFA steps (settings.ts handle2fa), but only the TOTP step is tested; docs/design/token-storage.md's mock-e2e list names both MFA steps. Add a unit test for the WebAuthn step and an e2e MFA case.
<!-- SECTION:DESCRIPTION:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-11-25T21:10:00Z

---

PR #216 review: also add an MFA case to the mock e2e (e2e/cookie-login.spec.ts), or narrow docs/design/token-storage.md's Mock e2e list ('on both MFA steps') to what exists.

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #277 (c03fa3c0): added unit pin for cookie-login WebAuthn MFA opt-in/CSRF headers in src/webpage/cookieLogin.test.ts and mock-e2e TOTP + WebAuthn MFA cookie-login specs in e2e/cookie-login.spec.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
