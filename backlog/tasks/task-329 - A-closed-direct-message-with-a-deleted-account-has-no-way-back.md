---
id: TASK-329
title: A closed direct message with a deleted account has no way back
status: Done
assignee: []
created_date: '2026-12-24T00:40:46Z'
updated_date: '2026-12-24T06:47:42Z'
labels:
  - ux
  - server-joint
dependencies: []
priority: medium
ordinal: 253960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: Machloket Server, 2026-12-23; Lila ruled the same day that reopening must work. A closed direct message leaves the list. POST /users/@me/channels with the deleted account's id opens it again (200, same channel id), or answers 404 with code 10013 if the two never had one. Give people a place to reopen it from.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lila, 2026-12-24: a "Closed chats" entry in the Direct Messages header lists every chat you closed, with Reopen beside each. Not a list kept on the device, and not only an undo notice. Waits for an endpoint that lists the caller's closed direct messages, asked of Machloket Server the same day. Also decide here what the profile popup's quick message box does for a deleted account: today it opens the chat and its text is refused.

Machloket Server agreed to the endpoint (its TASK-513): GET /users/@me/channels/closed, limit and before, newest message first, one-to-one chats that have messages. Not live yet; can be built against the mock. A server without it answers an error, so the entry hides there.

Built 2026-12-24 (branch feat/task-329-closed-chats). Reopen closes the list first, then opens the chat. The profile popup of a deleted account has no message box any more; its "Message user" menu entry still reopens the chat. The endpoint is live on the two local instances since 2026-12-24, not in production: the entry stays hidden there until it is.

Merged 2026-12-24 as PR #445.
<!-- SECTION:NOTES:END -->
