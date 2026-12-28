---
id: TASK-239
title: 'C7: acceptInvite already-a-member stable server error code — blocked on server'
status: Deferred
assignee: []
created_date: '2026-12-14T08:33:00Z'
updated_date: '2026-12-28T14:36:07Z'
labels:
  - server-bounded
  - invites
dependencies: []
priority: medium
ordinal: 170920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: server assigns a stable error code.

Split from TASK-68 (closed in PR #314). acceptInvite.ts currently matches "already a member" by an English regex because machloket-server (src/database/entities/Member.ts:51-55) still throws a code-less HTTPError("You are already a member of this guild", 400). Per the task brief, do not switch acceptInvite.ts before machloket-server sends a stable error code; once the server assigns one, match the stable code first with the regex fallback kept for stock Spacebar instances.
<!-- SECTION:DESCRIPTION:END -->
