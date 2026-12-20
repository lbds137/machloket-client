---
id: TASK-255
title: Slash-command MDSearchOptions siblings slice(0, 8) after worst-first sort
status: Done
assignee: []
created_date: '2026-12-20T10:52:00Z'
labels:
  - commands
dependencies: []
priority: low
ordinal: 186920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-243 (PR #341) pre-commit review. Three untouched callers in src/webpage/interactions/commands.ts sort worst-first or descending for MDSearchOptions prepend order and then call .slice(0, 8), which drops top candidates when more than 8 exist: Command.searchAtr (~:395-408), EntityOption.candidates (~:1488-1495, also ascending tie-break renders Z-A), and SubCommand branch offer() (~:1803-1808). Switch to keeping the top 8 before feeding worst-first (like StringOption.displayChoices in PR #341) and add >8 candidate unit pins.

Merged in PR #345 (`5a3011ca`). Follow-up same-class bug in `localuser.ts` (`MDFindChannel` / `MDFineMentionGen`) filed as TASK-256.
<!-- SECTION:DESCRIPTION:END -->
