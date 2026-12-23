---
id: TASK-320
title: >-
  The server list, the user panel and the add buttons can't be used from the
  keyboard
status: To Do
assignee: []
created_date: '2026-12-23T19:30:58Z'
labels: []
dependencies: []
priority: medium
ordinal: 244960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while doing TASK-312 (code reading, not run). None of these has a tab stop: the server list (home, server icons, folders, unread direct message badges, add a server, discovery; buildservers in src/webpage/localuser.ts, generateGuildIcon in guild.ts), the user panel at the bottom of the channel list (#userinfo and #settings in app.html), the plus beside a category (addchannel in channel.ts) and the new direct message row (dmline in direct.ts). So a keyboard user can't change server or open the settings by Tab. Use real buttons where the markup allows (docs/design/interaction-states.md), with a name for each icon and a ring that the list's edge doesn't cut.
<!-- SECTION:DESCRIPTION:END -->
