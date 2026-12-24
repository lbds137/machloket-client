---
id: TASK-337
title: A forwarded bot message with only components shows empty
status: Done
assignee: []
created_date: '2026-12-24T07:42:23Z'
updated_date: '2026-12-24T09:44:27Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 261960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A forward's snapshot reads attachments, embeds and content but not components (src/webpage/message.ts, forwardSnapshot), so a forwarded gallery, file or text panel of a bot draws nothing, and a reply to that forward has an empty preview. From code reading in the review of TASK-318; not run. Check first whether the server's snapshot carries components.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in #450: a forward draws the components it carries, with the bot's buttons and menus switched off. The empty preview of a text-only panel is TASK-342.
<!-- SECTION:FINAL_SUMMARY:END -->
