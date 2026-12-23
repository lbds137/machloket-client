---
id: TASK-309
title: A channel stays unread after its chat comes back into view in the phone layout
status: To Do
assignee: []
created_date: '2026-12-23T14:38:56Z'
labels: []
dependencies: []
priority: medium
ordinal: 233960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
With the drawer showing, messages in the focused channel are rightly not marked read (Channel.isChatViewActive). Showing the chat again with the header's arrow, or widening the window, calls nothing that marks them read, so the channel stays unread until a scroll or Escape. From code reading in the review of TASK-302, not run yet: write the failing test first. Likely fix: when the chat comes into view and its list is at the bottom, do what reaching the bottom does.
<!-- SECTION:DESCRIPTION:END -->
