---
id: TASK-270
title: Hide controls that do nothing: Mentions in DM search, server-wide switches in channel permissions
status: To Do
assignee: []
created_date: '2026-12-22T06:22:25Z'
updated_date: '2026-12-22T06:22:25Z'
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
- [ ] #1 DM search doesn't offer the Mentions filter
- [ ] #2 A channel's permission editor offers only the switches that work on a channel
- [ ] #3 Saving a channel override keeps any hidden bits it already had
<!-- AC:END -->
