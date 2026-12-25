---
id: TASK-358
title: 'Restore NSFW panel and #typediv when a channel flips NSFW live'
status: To Do
assignee: []
created_date: '2026-12-25T12:40:49Z'
labels:
  - bug
dependencies: []
priority: low
type: bug
ordinal: 282960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during PR #491 review (code reading, not reproduced). (1) If a channel was opened behind the NSFW gate, nsfwPannel() hid #typediv and replaced the messages with the NSFW panel; if nsfw later flips to false, refreshComposerLock unlocks the typebox, but #typediv stays hidden and the panel stays up until the channel is reopened. (2) If an already-open channel flips to NSFW while open, refreshComposerLock locks the composer, but already-loaded messages remain visible and no NSFW panel appears.
<!-- SECTION:DESCRIPTION:END -->
