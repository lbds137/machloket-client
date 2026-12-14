---
id: TASK-238
title: >-
  OAuth2: Authorized Apps management UI in User Settings (GET/DELETE
  /oauth2/tokens)
status: Done
assignee: []
created_date: '2026-12-14T01:27:00Z'
updated_date: '2026-12-14T02:31:00Z'
labels:
  - oauth2
  - ui
  - settings
dependencies: []
priority: medium
ordinal: 169920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up slice split from TASK-237 (OAuth2 browser consent screen UI, PR #308) consuming server TASK-419 endpoints:

- List the signed-in account authorized OAuth2 applications via GET /oauth2/tokens in User Settings (showing application name/icon and granted scopes).
- Allow revoking an authorization via DELETE /oauth2/tokens/:id with clear feedback and error handling.
- Add unit tests (including theme contrast check for any new styles) and mock-tier e2e coverage.
- Check docs/local/carried-lows.md for PR #308 OAuth2 review lows (bfcache pageshow reset, showBotInvite abort checks, authorize.html OG/description metadata, trimming unused OAuth2PromptApplication fields) to fold if touching oauth2/ files.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Landed in PR #309 (rebased onto main as 693c83d3, dd7144b8, 7d522255; head 97b716da, merged 2026-12-14T02:29:23Z). Shipped Authorized Apps User Settings panel (lazy GET/DELETE /oauth2/tokens, confirmation Dialog with Cancel/Escape focus return, WCAG AA contrast across all themes, unit + Playwright e2e tests) and folded all 5 PR #308 OAuth2 review lows.
<!-- SECTION:NOTES:END -->
