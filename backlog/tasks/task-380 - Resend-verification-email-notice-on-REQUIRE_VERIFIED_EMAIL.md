---
id: TASK-380
title: Resend verification email notice on REQUIRE_VERIFIED_EMAIL
status: To Do
assignee: []
created_date: '2026-12-27T07:07:35Z'
labels:
  - auth
  - launch
dependencies: []
priority: high
ordinal: 304960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Gateway READY carries required_action = 'REQUIRE_VERIFIED_EMAIL' while an account's email is unconfirmed. Add a notice with a resend button calling POST /auth/verify/resend (204 sent, 400 already verified or no address, 503 mail not configured). Also evaluate whether signed-out users receiving login.code = ACCOUNT_LOGIN_VERIFICATION_EMAIL need a resend flow.
<!-- SECTION:DESCRIPTION:END -->
