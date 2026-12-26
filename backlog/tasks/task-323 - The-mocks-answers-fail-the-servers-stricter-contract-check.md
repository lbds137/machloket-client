---
id: TASK-323
title: The mock's answers fail the server's stricter contract check
status: To Do
assignee: []
created_date: '2026-12-23T21:46:24Z'
updated_date: '2026-12-26T20:55:53Z'
labels: []
dependencies: []
priority: medium
type: task
ordinal: 247960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The server's list of known mismatches is empty since 2026-12-23, so the opt-in check (MACHLOKET_SERVER_CONTRACT) no longer excuses anything. Run that day on contract.spec.ts, session-401.spec.ts and settings-app.spec.ts: 14 of 21 tests fail, all on the same 11 lines. The rest of the tier has not been run with the check.

- GUILD_CREATE: version, properties, lazy and data_mode are not sent any more; nor guild_id on a role, nor retention_policy_id and created_at on a channel.
- READY: index in user_settings is not sent.
- POST auth/login: the mock's answer matches none of the declared shapes.
- GET guilds/:id/members/:id: premium_since is an empty string in the mock; the server declares a number or null.

Also in src/webpage/jsontypes.ts: RELATIONSHIP_UPDATE and RELATIONSHIP_REMOVE are typed as relationJson but carry no user (id, nickname, type, user_ignored, since, stranger_request). The code copes: localuser.ts falls back to getUser.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Seen with TASK-329, 2026-12-24: the server's CHANNEL_CREATE for a direct message carries origin_channel_id, which its gateway schema leaves out. That one is the schema's gap, not the mock's.

2026-12-26 (folded from TASK-137):
- (a) Run the whole mock tier once with MACHLOKET_SERVER_CONTRACT set (local run, private schemas) and fix mock drift (only boot spec run so far).
- (b) Ask Machloket Server to add GUILD_CREATE to its own contract walk (beside the CHANNEL_CREATE origin_channel_id schema gap already noted above).
<!-- SECTION:NOTES:END -->
