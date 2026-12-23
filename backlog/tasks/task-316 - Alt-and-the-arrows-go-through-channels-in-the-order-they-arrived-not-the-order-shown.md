---
id: TASK-316
title: >-
  Alt and the arrows go through channels in the order they arrived, not the
  order shown
status: To Do
assignee: []
created_date: '2026-12-23T17:34:12Z'
labels: []
dependencies: []
priority: medium
ordinal: 240960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The channel list sorts by position (guild.ts sortchannels sorts headchannels), but getNavigableChannels in index.ts walks guild.channels, which keeps the order the server sent until some channel is updated. Seen 12-23 in the mock: with a channel at position 1 sent last, Alt+Down from the first channel skipped it and opened the one at position 2. Categories are not followed either. Walk the list as shown.
<!-- SECTION:DESCRIPTION:END -->
