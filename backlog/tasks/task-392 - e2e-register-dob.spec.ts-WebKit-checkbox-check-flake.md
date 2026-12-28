---
id: TASK-392
title: e2e/register-dob.spec.ts WebKit checkbox check flake
status: Done
assignee: []
created_date: '2026-12-27T20:49:44Z'
updated_date: '2026-12-28T01:36:25Z'
labels:
  - tests
dependencies: []
priority: low
ordinal: 316960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
1st sighting on PR #528 CI run 52166612364 job 161311696644 (2026-12-27) on [webkit-phone] e2e/register-dob.spec.ts:38 (fillCommonFields line 35): locator.check on input[type=checkbox] failed with 'Clicking the checkbox did not change its state'.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Closed in PR #533 (3e93c360): wrapped register TOS checkbox in a semantic <label> and waited for enabled submit in register-dob/register-signup-code e2e specs.
<!-- SECTION:NOTES:END -->
