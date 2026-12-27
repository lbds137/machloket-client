---
id: TASK-378
title: Handle gateway THREAD_LIST_SYNC event
status: To Do
assignee: []
created_date: '2026-12-27T06:24:45Z'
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
