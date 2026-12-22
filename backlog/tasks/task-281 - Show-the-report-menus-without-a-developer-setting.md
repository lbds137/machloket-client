---
id: TASK-281
title: Show the report menus without a developer setting
status: Done
assignee: []
created_date: '2026-12-22T21:31:04Z'
updated_date: '2026-12-22T22:48:22Z'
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
- [x] #1 With default settings, Report is offered on another person's message, another user, a bot, a server you don't own and a discovery entry, and never on your own
- [x] #2 A report sent from the client against a real server with the reporting route is stored, and the success screen shows
- [x] #3 An instance without the reporting route gives a clear refusal, or the entry is hidden there
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged 2026-12-22 as PR #395 (main d596d69e). The developer setting is gone; Report shows on another person's message, user, bot, server and discovery entry, never your own. e2e-real/reports.spec.ts stored all five kinds on a real server (run on e60f2a8e; the review fixes after it were covered by unit tests and the mock tier). A 404 gives a plain refusal. Lows L326-L331. Known gap, server side: some stock menu choices only open a placeholder page and store nothing; Lila chose to merge anyway.
<!-- SECTION:FINAL_SUMMARY:END -->
