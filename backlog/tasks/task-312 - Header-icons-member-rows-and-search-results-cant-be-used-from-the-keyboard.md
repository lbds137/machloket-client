---
id: TASK-312
title: Header icons, member rows and search results can't be used from the keyboard
status: To Do
assignee: []
created_date: '2026-12-23T15:28:25Z'
labels: []
dependencies: []
priority: medium
ordinal: 236960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the work on TASK-311 (code reading, not run). The header's pins and inbox icons have no tab stop, and neither do the rows of the member list or the search results, so the views TASK-311 opened to the keyboard have little to act on once inside. Between 601 and 1000 px the folded search box is a tab stop with no width, and its magnifier isn't one. With the channel list showing in the phone layout, Tab still goes on into the chat out of sight beside it. utils/viewKeys.ts has actAsButton and setCovered for this; new buttons should be real ones where the markup allows (docs/design/interaction-states.md).
<!-- SECTION:DESCRIPTION:END -->
