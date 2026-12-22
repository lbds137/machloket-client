---
id: TASK-283
title: The server region box in Server Settings always loads empty
status: To Do
assignee: []
created_date: '2026-12-22T23:06:43Z'
labels:
  - settings
  - contract
dependencies: []
priority: low
ordinal: 207960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
guild.ts fills the Server Settings region box from this.properties.region, but the properties the server sends in READY and GUILD_CREATE have no region (its ReadyGuildDTO; confirmed against a real instance's READY, 2026-12-22). So the box is blank until something else about the server changes, even when a region is stored. The mock used to send one, which hid this. Discord itself no longer has a server-wide region. Decide: remove the box, or read the value from GET /guilds/:id when the page opens. Found by TASK-137 step 1.
<!-- SECTION:DESCRIPTION:END -->
