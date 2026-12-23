---
id: TASK-289
title: >-
  Your own server membership is asked for once, so a failed request hides your
  permissions until a reload
status: Done
assignee: []
created_date: '2026-12-23T02:23:21Z'
updated_date: '2026-12-23T03:48:29Z'
labels: []
dependencies: []
priority: low
ordinal: 213960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
guild.member (src/webpage/guild.ts) is only set when the server is first built. If that request fails, or READY has no merged_members entry, later member updates and lookups for yourself do not set it, so the server menu keeps hiding what you may do. Also when it lands late: the server icon's unread mark is not worked out again, and a profile card or report dialog opened early lacks its role or timeout controls until reopened. From the review of TASK-286, by reading the code, not run.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After a failed own-membership request, the membership is filled in without a reload
- [x] #2 When it lands late, the server icon shows its unread state
<!-- AC:END -->
