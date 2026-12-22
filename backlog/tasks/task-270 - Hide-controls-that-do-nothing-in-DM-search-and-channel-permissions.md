---
id: TASK-270
title: >-
  Hide controls that do nothing: Mentions in DM search, server-wide switches in
  channel permissions
status: Done
assignee: []
created_date: '2026-12-22T06:22:25Z'
updated_date: '2026-12-22T16:18:59Z'
labels: []
dependencies: []
priority: low
ordinal: 194970
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DM search offers a Mentions filter, but the channel search route doesn't read it. The channel permission editor (role.ts) offers every server-wide switch, such as Administrator, Kick and Ban, though a channel override on those does nothing.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 DM search doesn't offer the Mentions filter
- [x] #2 A channel's permission editor offers only the switches that work on a channel
- [x] #3 Saving a channel override keeps any hidden bits it already had
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
AC 2-3 shipped in PR #387: a channel list leaves out the 12 permissions with no channel type, and a save keeps bits it has no switch for. AC 1 (DM search) is open.

AC 1 shipped in PR #389 (25487c6f), 2026-12-22.
<!-- SECTION:NOTES:END -->
