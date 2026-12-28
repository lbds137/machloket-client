---
id: TASK-367
title: 'Review lows: channel build, drag and rail-keys (PRs #481, #497)'
status: Done
assignee: []
created_date: '2026-12-26T20:56:10Z'
updated_date: '2026-12-28T05:55:47Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: PR #505 (2913c1e5) folded the two src/webpage/channel.ts lows (Channel.focus() opts JSDoc and private isCurrentBuild(gid) helper). Remaining items: channelBuild.test.ts, rail-keys.spec.ts, channelDrag.test.ts.

PR #508 (TASK-378, gateway THREAD_LIST_SYNC) round-2 review lows (all low):
- (low) Guild.createChannelpac (src/webpage/guild.ts:3013): decide whether orphaned threads (parent arrives later) should be re-parented now that they no longer fall back to headchannels.
- (low) Synced forum posts call archivedPostLeft(false) (no newly_created) and bump archiveLosses; skip for sync-created posts if archiveLosses drives costly work.
- (low) Optional: drop redundant early channelids.delete in delChannel or note why it stays.
- (low) Optional: preserve Direct headchannels === channels alias in detachChannels.
- (low) Localuser.createChannel redraws channel list on every repeat create (consistent with updateChannel; keep an eye on frequency).
- (low) Add a test for deleting a known thread through delChannel/detachChannels.

2026-12-27 (PR #535 TASK-393 r1 PASS 0M/6L, a193c76d): (1) consider setTimeout(0) instead of requestAnimationFrame for forum post error repeat-announce so hidden tabs also re-announce; (2) drop duplicate input listener on area in renderForum or comment why both area input and md.giveBox clearError stay; (6) add a comment mapping fetch mocks to steps in forumNewPost.test.ts retry test.

2026-12-28: Shipped in PR #539 (7305ec0b). Remaining optional items (orphaned thread re-parenting decision, createChannel redraw frequency) folded into TASK-395.
<!-- SECTION:NOTES:END -->
