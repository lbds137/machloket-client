---
id: TASK-342
title: A reply to a bot's text-only panel has an empty preview
status: Done
assignee: []
created_date: '2026-12-24T09:26:30Z'
updated_date: '2026-12-24T10:27:37Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 266960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The reply bar and the inbox read a message's content and media (message.ts, previewContent; localuser.ts, inboxPreview), not the text inside a bot's components, so a panel that holds only text previews as nothing, forwarded or not. From code reading in the review of TASK-337; the empty reply is pinned by the no-media row in message-forward.test.ts. Goes with TASK-338, which has the same gap in notifications.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged 2026-12-24 as PR #451.
<!-- SECTION:NOTES:END -->
