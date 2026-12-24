---
id: TASK-330
title: The server menu in the channel list's header can't be opened from the keyboard
status: To Do
assignee: []
created_date: '2026-12-24T00:40:48Z'
labels:
  - accessibility
dependencies: []
priority: medium
ordinal: 254960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-320, by reading. The header above the channel list (servertd, set up in loadGuild in src/webpage/localuser.ts) opens the server's menu by click only: it has no tab stop, role or name. The same menu opens from the server's icon with the menu key, so there is a way round.
<!-- SECTION:DESCRIPTION:END -->
