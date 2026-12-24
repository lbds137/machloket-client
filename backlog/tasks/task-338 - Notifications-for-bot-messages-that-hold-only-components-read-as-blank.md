---
id: TASK-338
title: Notifications for bot messages that hold only components read as blank
status: Done
assignee: []
created_date: '2026-12-24T07:42:25Z'
updated_date: '2026-12-24T10:27:35Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 262960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/webpage/notificationHandler.ts falls back to the blank-message text and shows no picture when a message has no content, attachments or embeds. Components.hasMedia (added with TASK-318) says whether there is media to name. From code reading in the review of TASK-318; not run.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged 2026-12-24 as PR #451.
<!-- SECTION:NOTES:END -->
