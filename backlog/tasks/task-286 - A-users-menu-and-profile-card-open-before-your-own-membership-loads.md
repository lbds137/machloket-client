---
id: TASK-286
title: A user's menu and profile card open before your own membership loads
status: In Progress
assignee: []
created_date: '2026-12-23T02:05:17Z'
updated_date: '2026-12-23T02:16:33Z'
labels: []
dependencies: []
priority: low
ordinal: 210960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
guild.member (src/webpage/guild.ts) is declared as always set, but it arrives by a request and stays unset when that request fails. The moderation entries of a user's right-click menu and the profile card's role button (src/webpage/user.ts) read it without checking, so they throw. From reading the code, not run. Found in the weekly upstream check (Fermo 098d1745).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With your own membership missing, a member's right-click menu opens without the moderation entries
- [ ] #2 With your own membership missing, the profile card opens without the role button
<!-- AC:END -->
