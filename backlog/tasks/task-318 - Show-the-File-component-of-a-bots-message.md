---
id: TASK-318
title: Show the File component of a bot's message
status: In Progress
assignee: []
created_date: '2026-12-23T17:39:06Z'
updated_date: '2026-12-24T07:21:03Z'
labels: []
dependencies: []
priority: medium
ordinal: 242960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
toComp in src/webpage/interactions/compontents.ts has no case for a File component (type 13), so it shows the not-implemented text, which componentFailure.test.ts pins. The server now fills in file.url, file.proxy_url, name, size and spoiler for a file uploaded with the message (reported by the server project 12-23; merged there, not deployed). Draw it like a file attachment, loaded from proxy_url, with its spoiler cover, name and size.
<!-- SECTION:DESCRIPTION:END -->
