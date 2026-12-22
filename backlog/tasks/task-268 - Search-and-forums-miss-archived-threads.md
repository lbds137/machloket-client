---
id: TASK-268
title: Search and forums miss archived threads
status: Done
assignee: []
created_date: '2026-12-22T06:22:25Z'
updated_date: '2026-12-22T19:16:45Z'
labels: []
dependencies: []
priority: low
ordinal: 194950
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Message search drops hits in threads the client hasn't loaded, and archived threads aren't in the gateway's start-up list. Forum search never sends the typed words (fetchThreads in channel.ts; the server takes a name filter) and matches only the archived posts already loaded. No server auto-archive or client archive action was found in the December audit, so this is rare today.
Trigger: must be done before any auto-archive or archive action is switched on.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A search hit in a thread the client hasn't loaded is shown, by loading the thread or labelling the hit
- [x] #2 Typing in a forum's search asks the server by name and pages through every archived match
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR 392. Hits in unloaded threads load the thread (5 at a time) or are counted under the results; forum search sends the name and pages through every archived match. Review lows are in the carried-lows file, L310 to L314.
<!-- SECTION:NOTES:END -->
