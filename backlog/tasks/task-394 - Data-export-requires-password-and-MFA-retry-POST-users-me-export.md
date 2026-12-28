---
id: TASK-394
title: Data export requires password and MFA retry (POST /users/@me/export)
status: To Do
assignee: []
created_date: '2026-12-28T02:41:08Z'
labels:
  - launch
  - privacy
  - mfa
dependencies: []
priority: high
ordinal: 318960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Switch data export from GET /users/@me/export to POST /users/@me/export with JSON body { password } (or {} for passwordless accounts), handling 400 field errors (BASE_TYPE_REQUIRED, INVALID_PASSWORD) and 400 code 60003 MFA retry via mfaRetry (X-Discord-MFA-Authorization). Fall back to GET /users/@me/export on 404/405 during rollout so client can deploy ahead of server release (planned 2027-01-05 to 2027-01-07); remove fallback after server release. Places: src/webpage/utils/dataExport.ts, src/webpage/localuser.ts, e2e/mock/index.ts, e2e/settings-privacy.spec.ts. Target due before 2027-01-05.
<!-- SECTION:DESCRIPTION:END -->
