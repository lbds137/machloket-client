---
id: TASK-281
title: Show the report menus without a developer setting
status: To Do
assignee: []
created_date: '2026-12-22T21:31:04Z'
labels: []
dependencies: []
priority: high
ordinal: 205960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Reports must work before launch (owner ruling 2026-12-20). The server stores a report and answers 200 with its id (server TASK-439), but every report menu entry in the client (message.ts, user.ts for users and bots, guild.ts, discovery.ts) is visible only when the developer setting reportSystem is on, and it defaults to false (utils/storage/devSettings.ts). An ordinary user cannot report anything. Other instances may not answer the report-menu route; makeReport already shows a refusal then.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With default settings, Report is offered on another person's message, another user, a bot, a server you don't own and a discovery entry, and never on your own
- [ ] #2 A report sent from the client against a real server with the reporting route is stored, and the success screen shows
- [ ] #3 An instance without the reporting route gives a clear refusal, or the entry is hidden there
<!-- AC:END -->
