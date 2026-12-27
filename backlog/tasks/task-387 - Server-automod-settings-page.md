---
id: TASK-387
title: Server automod settings page
status: Done
assignee: []
created_date: '2026-12-27T15:02:14Z'
updated_date: '2026-12-27T18:56:27Z'
due_date: '2027-01-09'
labels:
  - settings
  - u-api
  - server-bounded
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

2026-12-27: Merged in PR #526 (dda12d8d). claude-review r1 BLOCK (1M/8L), r2 PASS (0M/8L); cloud-test r1 red, r2 and r3 green; CI Chromium + WebKit green.
<!-- SECTION:NOTES:END -->
