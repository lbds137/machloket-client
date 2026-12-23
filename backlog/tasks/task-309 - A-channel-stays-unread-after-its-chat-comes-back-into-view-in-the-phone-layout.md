---
id: TASK-309
title: A channel stays unread after its chat comes back into view in the phone layout
status: Done
assignee: []
created_date: '2026-12-23T14:38:56Z'
updated_date: '2026-12-23T16:11:41Z'
labels: []
dependencies: []
priority: medium
ordinal: 233960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
With the drawer showing, messages in the focused channel are rightly not marked read (Channel.isChatViewActive). Showing the chat again with the header's arrow, or widening the window, calls nothing that marks them read, so the channel stays unread until a scroll or Escape. From code reading in the review of TASK-302, not run yet: write the failing test first. Likely fix: when the chat comes into view and its list is at the bottom, do what reaching the bottom does.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Whatever brings the chat back into view marks its channel read when the list is at the newest message. One showChat() replaces the places that set the toggle by hand; TASK-310 can use it.
<!-- SECTION:FINAL_SUMMARY:END -->
