---
id: TASK-386
title: Server verification level picker and 50009 refusal copy
status: Done
assignee: []
created_date: '2026-12-27T15:02:13Z'
updated_date: '2026-12-27T17:28:25Z'
due_date: '2027-01-09'
labels:
  - settings
  - u-api
  - parity
dependencies: []
priority: high
ordinal: 310960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add a verification level picker (0-3) to server settings for members with MANAGE_GUILD, sending verification_level on PATCH /guilds/:id only when changed, showing any stored 4 as 3 without offering phone verification, and explaining each level plus the role/owner/bot exemption in plain words. Handle 403 code 50009 with a plain-word message explaining what is missing while keeping unsent composer text intact.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Merged via PR #524 (420bffbf); claude-review r1 PASS (0M/6L).
<!-- SECTION:NOTES:END -->
