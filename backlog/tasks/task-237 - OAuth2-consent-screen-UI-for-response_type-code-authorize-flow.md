---
id: TASK-237
title: 'OAuth2: browser consent screen UI for response_type=code authorize flow'
status: Done
assignee: []
created_date: '2026-12-13T23:27:00Z'
updated_date: '2026-12-14T01:27:00Z'
labels:
  - oauth2
  - ui
dependencies: []
priority: medium
ordinal: 168920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: peer ping from `machloket-server` 2026-12-13 (server TASK-419 U1-U3 landed on main via PRs #394, #396, #399, #404: `GET/POST /oauth2/authorize` code flow, `POST /oauth2/token`, `GET/DELETE /oauth2/tokens`, scoped `GET /users/@me` and `GET /oauth2/userinfo`).

`src/webpage/oauth2/auth.ts` currently handles only the bot-add flow (`showBotInvite`). Add the browser OAuth2 consent screen UI for `response_type=code` consuming `GET/POST /oauth2/authorize`:
- Display the requesting application and its requested scopes clearly for `response_type=code` (and allow choosing/confirming the account on the target instance, filtering logged-out accounts per TASK-2(f)).
- Handle Approve / Deny via `POST /oauth2/authorize` and follow the returned redirect URI.
- Handle RFC 6749 §4.1.2.1 browser error redirects cleanly (only redirect when `redirect_uri` is validated/trusted by the server response; render safe inline errors otherwise — never open-redirect to unvalidated query params).
- Consider also exposing authorized-app management (`GET/DELETE /oauth2/tokens`) in settings or filing that as a follow-up slice if kept separate from the consent screen.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Landed in PR #308 (25bc4013, 2026-12-13; head fb9c0352): browser OAuth2 response_type=code consent screen UI (src/webpage/oauth2/oauth2Code.ts, auth.ts, style.css, translations/en.json), RFC 6749 s4.1.2.1 inline error handling & strict server redirect origin+path validation, logged-out/ended-elsewhere account filtering across both code and bot-invite flows (completing oauth2/auth.ts slice of TASK-2(f)), unit + WCAG AA contrast tests, and mock-tier Playwright e2e (e2e/oauth2-authorize.spec.ts). Authorized Apps management UI (GET/DELETE /oauth2/tokens) split into TASK-238.
<!-- SECTION:NOTES:END -->
