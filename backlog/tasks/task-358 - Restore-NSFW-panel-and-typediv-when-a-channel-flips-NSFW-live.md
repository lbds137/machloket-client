---
id: TASK-358
title: 'Restore NSFW panel and #typediv when a channel flips NSFW live'
status: Done
assignee: []
created_date: '2026-12-25T12:40:49Z'
updated_date: '2026-12-25T15:23:50Z'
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #494 (6fdc0b22..cc2164c3). Live CHANNEL_UPDATE NSFW flips on an open channel now abandon in-flight builds, delete the scroller, clear loading/search popup, render the NSFW panel, refresh slowmode + composer lock, and preserve unsaved drafts/attachments via Channel.reopen() + Localuser.clearChannelFocus(); clearing NSFW reopens cleanly without pushing a duplicate history entry. Also landed all 5 PR #491 composer/file-refusal lows.
<!-- SECTION:FINAL_SUMMARY:END -->
