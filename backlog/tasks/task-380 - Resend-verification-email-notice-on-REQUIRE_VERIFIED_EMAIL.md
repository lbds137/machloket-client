---
id: TASK-380
title: Resend verification email notice on REQUIRE_VERIFIED_EMAIL
status: Done
assignee: []
created_date: '2026-12-27T07:07:35Z'
updated_date: '2026-12-27T09:06:23Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 Draft copy for Lila (before finalizing):
- Banner text: 'Please confirm your email address. Check your inbox for the verification link.'
- Button: 'Resend email' (in flight: 'Sending…')
- 204 sent: 'Verification email sent. Check your inbox.'
- 400 (already verified / no address): 'Your email is already verified, or no email address is set.'
- 503 (mail not configured): 'Email sending isn't set up on this server right now. Contact an admin if you need help.'
- 429 (rate limited): 'Please wait a moment before asking for another email.'
- Other error / offline: 'Couldn't send the verification email. Try again in a moment.'
Signed-out ACCOUNT_LOGIN_VERIFICATION_EMAIL evaluation: login.ts shows the server error text, with no resend button because POST /auth/verify/resend requires an authenticated session. If the server blocks login for unverified accounts (rather than signing them in with READY required_action = REQUIRE_VERIFIED_EMAIL), a signed-out resend flow needs a server-side unauthenticated rate-limited endpoint first — ask Machloket Server to file its half if Lila wants signed-out resend.

2026-12-27: Merged PR #513 (9a1c8bfa) via automerge. Full cloud suite task380-r4-30a7d31c96-20261227T083145Z green; claude-review r1 BLOCK (1M/7L), r2 PASS (0M/5L), r3 PASS (0M/5L; lows logged on TASK-370). Verified #verifyEmailScreen live on client-production-b6fc697a.up.railway.app/app.html.
<!-- SECTION:NOTES:END -->
