---
id: TASK-333
title: The inbox marks its open tab by background colour only
status: Done
assignee: []
created_date: '2026-12-24T03:32:52Z'
updated_date: '2026-12-24T04:56:07Z'
labels: []
dependencies: []
priority: medium
ordinal: 257960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unread and Mentions in the inbox show which is open only by a different background (.inboxTab.active in src/webpage/public/style.css), and nothing tells a screen reader. Give the open one a mark that isn't a colour and aria-current, as the friends tabs have since TASK-332 (.friendTab in style.css). Code: renderInboxMenu in src/webpage/localuser.ts. Found during TASK-332.
<!-- SECTION:DESCRIPTION:END -->
