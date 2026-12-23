---
id: TASK-310
title: Some ways to open a channel leave the phone layout on the channel list
status: To Do
assignee: []
created_date: '2026-12-23T14:38:58Z'
labels: []
dependencies: []
priority: medium
ordinal: 234960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Only a channel row, a DM row or badge, a click in the chat, the header's arrow and the first page load check #maintoggle. A server icon, Alt+Up/Down, a notification and a link to a channel load the channel without it, so in the phone layout the channel opens out of sight behind the list, and a wide window that is narrowed later shows the list instead of the chat. Decide per route: a server icon should probably stay on the list, the others should show the chat. Same area, both chosen by device instead of layout: channel.ts focuses the composer on a computer even when the chat is out of sight, and direct.ts picks the friends tabs and add-friend form by device. From the review of TASK-302.
<!-- SECTION:DESCRIPTION:END -->
