---
id: TASK-119
title: 'Member menu: Roles group before moderation, like Discord'
status: Done
assignee: []
created_date: '2026-11-24T14:02:00Z'
updated_date: '2026-12-27T05:19:14Z'
labels:
  - parity
dependencies: []
priority: medium
ordinal: 50920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Discord glance 2026-11-24 (Claude in Chrome, Lila's web client, right-click on a member-list row; one member, a bot, in one guild, with her permissions there; Timeout/Ban rows did not appear): Discord's member context menu is Profile, Mention, Message, Add Note | Change Nickname, Apps, Ignore, Block (red) | Roles | Open in Mod View, Kick (red) | Copy User ID. Ours (pinned by e2e/member-menu.spec.ts 'the member menu orders moderation, then roles, then copy-id') puts moderation BEFORE roles. Fix: move the roles group above the moderation group, update the e2e pin (red-first: change the pin's expected order, watch it fail, then reorder). Re-check where Timeout and Ban sit in Discord with a member Lila can time out/ban before landing (a human member on a guild she moderates). Also noted: Discord's Block row is red.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Merged in PR #504 (1a07b032). Reordered User.setUpContextMenu (src/webpage/user.ts) to Roles (Add/Remove roles) -> divider -> moderation (Timeout/Remove timeout/Kick/Ban) -> divider -> Copy User ID (verified against Discord's native member context menu order: Roles, then Timeout/Kick/Ban, then Copy User ID), marked Block user red, and updated userMenuOrder.test.ts and e2e/member-menu.spec.ts. Cloud suite task119-3995c0b746-20261227T045921Z green on first run; claude-review 1 round (PASS, 0M/3L). PR #504 code/test lows appended to TASK-370.
<!-- SECTION:NOTES:END -->
