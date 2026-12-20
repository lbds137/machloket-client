---
id: TASK-181
title: >-
  A superseded login whose code succeeds late can leave a second 2FA prompt
  after the user is logged in
status: Done
assignee: []
created_date: '2026-11-26T15:59:00Z'
updated_date: '2026-12-20T16:54:00Z'
labels:
  - auth
dependencies: []
priority: low
ordinal: 112920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Review low 3 on PR #228 (user-visible). A re-submit while the first submit's 2FA code is on the wire goes out by token; if the first code then succeeds, the user is logged in (cookie) while the re-submit may still raise its own 2FA prompt and a second login. Documented as the same rule as two forms' logins (cookieOptIn doc in src/webpage/utils/utils.ts). Decide whether a late success should cancel the re-submit's prompts.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in PR #349 (`5893a491`, `b904da02`): added opt-in `Form.close()` for one-shot login/register forms, pre-abort guards in `handle2fa()`/`handleMfa()`/`promptLoginCode()`/`Form.doFetch()`, `codeForm.close()` on cancellation, one-shot `completed` guard in `makeLogin`/`makeRegister` (recording late orphaned browser cookies via `recordOrphanedCookie()` without clobbering the winning token account), and updated `docs/design/token-storage.md` and unit tests (`cookieLogin.test.ts`, `formSubmit.test.ts`).
<!-- SECTION:NOTES:END -->
