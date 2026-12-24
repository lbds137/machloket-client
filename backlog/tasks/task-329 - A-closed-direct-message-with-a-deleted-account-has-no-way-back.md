---
id: TASK-329
title: A closed direct message with a deleted account has no way back
status: To Do
assignee: []
created_date: '2026-12-24T00:40:46Z'
labels:
  - ux
  - server-joint
dependencies: []
priority: medium
ordinal: 253960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: Machloket Server, 2026-12-23; Lila ruled the same day that reopening must work. A closed direct message leaves the list. POST /users/@me/channels with the deleted account's id opens it again (200, same channel id), or answers 404 with code 10013 if the two never had one. Give people a place to reopen it from.
<!-- SECTION:DESCRIPTION:END -->
