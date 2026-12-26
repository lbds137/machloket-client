---
id: TASK-367
title: 'Review lows: channel build, drag and rail-keys (PRs #481, #497)'
status: To Do
assignee: []
created_date: '2026-12-26T20:56:10Z'
labels:
  - review-lows
  - channels
dependencies: []
priority: low
type: chore
ordinal: 291960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (verified open on main):

- In src/webpage/channelBuild.test.ts ('tryfocusinfinate's focus does not reopen...'), wait for expect(channel.getMessages).toHaveBeenCalled() before calling clearChannelFocus() so the test actually enters focus() instead of abandoning right after getDiv().
- Document in Channel.focus() opts JSDoc (src/webpage/channel.ts) that openIfClosed: false without genid drops the call when any newer build (including the same channel's) bumps Channel.genid.
- (Optional) Extract the repeated gid === Channel.genid && this.localuser.channelfocus === this check in src/webpage/channel.ts into a small private helper (e.g. isCurrentBuild(gid)).
- (Optional) Give await sawAfter in e2e/rail-keys.spec.ts a bounded wait with a clear failure message.
- (Optional) Guard unknown permission names or share bits() in src/webpage/channelDrag.test.ts manager(g).
<!-- SECTION:DESCRIPTION:END -->
