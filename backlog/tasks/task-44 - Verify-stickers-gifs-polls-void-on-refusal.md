---
id: TASK-44
title: 'Verify: stickers/gifs/polls void-on-refusal'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T16:33:00Z'
labels:
  - probe-first
  - owner-input
dependencies: []
priority: medium
ordinal: 650
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Correction 11-18: main sends + DM-open have failed-bubble handling, but no later ship record was found for the stickers/gifs/polls void-on-refusal half — status UNRESOLVED. Verify on the next touch of those send paths; if still void, the fix shape (an inline failed-send notice carrying the server's message) is user-visible -> owner pick before building. Related LOW: an empty channel's refused first send leaves topid = the fake id (self-heals on the next real message).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Verified 2026-12-14: already shipped in d3faec06 (2026-10-04, Channel.showSendError inline notice above composer) and f18e6679 (2026-11-02, Channel.sendMessage default onRes=() => false keeps failed bubble with Retry/Delete and passes poll.question.text into makeFakeMessage). Checked all three callers: stickers (src/webpage/localuser.ts:6264), GIFs (src/webpage/localuser.ts:6395), and polls (src/webpage/localuser.ts:7144) omit onRes and route through this path; pinned in src/webpage/messageSend.test.ts:141-168. Related topid LOW moved to TASK-46 (g).
<!-- SECTION:NOTES:END -->
