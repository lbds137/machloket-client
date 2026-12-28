---
id: TASK-394
title: Data export requires password and MFA retry (POST /users/@me/export)
status: Done
assignee: []
created_date: '2026-12-28T02:41:08Z'
updated_date: '2026-12-28T05:17:58Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28: Merged PR #538 (eb96bcf3, r1 PASS 0M/7L; cloud r1 hit unrelated rekeyGuard.test.ts:552 + precacheManifest connect timeout, r2 green). Privacy settings data export now prompts for password, posts to /users/@me/export with 60003 MFA retry and 400 field errors, and falls back to GET on 404/405. Review lows logged on TASK-395.
<!-- SECTION:NOTES:END -->
