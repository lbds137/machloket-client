---
id: TASK-387
title: Server automod settings page
status: To Do
assignee: []
created_date: '2026-12-27T15:02:14Z'
updated_date: '2026-12-27T15:56:01Z'
due_date: '2027-01-09'
labels:
  - settings
  - u-api
  - server-bounded
  - deferred
dependencies: []
priority: high
ordinal: 311960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Build the server automod settings page over /guilds/:id/auto-moderation/rules (blocked words with wildcards and allow list, mention limit; block/alert/timeout actions; no regex, spam, presets, or profile rules).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Deferred trigger: promote to To Do once the server merges the final automod API contract.

2026-12-27: Trigger met — server merged PR #684 automod save contract (docs/local/from-server-task592.md); promoted from Deferred to High/To Do (due 2027-01-09).
<!-- SECTION:NOTES:END -->
