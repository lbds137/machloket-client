---
id: TASK-378
title: Handle gateway THREAD_LIST_SYNC event
status: Done
assignee: []
created_date: '2026-12-27T06:24:45Z'
updated_date: '2026-12-27T07:41:34Z'
labels:
  - gateway
  - threads
dependencies: []
priority: medium
ordinal: 302960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Handle gateway THREAD_LIST_SYNC ({guild_id, channel_ids, threads, members}). For each channel id in channel_ids: (1) drop unarchived threads under that channel not present in threads (keep archived threads); (2) create or update each thread in threads; (3) apply the user's own thread membership from members. Must also work when received without a preceding CHANNEL_UPDATE (e.g. MANAGE_THREADS permission change on an already-visible channel) and when a subsequent THREAD_CREATE arrives for an already-synced thread.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #508 (merge ca9c9fa6). 2 claude-review rounds (r1 BLOCK 1M/6L, r2 PASS 0M/6L); first cloud run green (task378-fix-5c6d77613e-20261227T065458Z; r2 task378-r2-19888c6824-20261227T071946Z green). Round-2 lows logged on TASK-367.
<!-- SECTION:NOTES:END -->
