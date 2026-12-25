---
id: TASK-359
title: >-
  In-flight channel build can hijack navigation via clearChannelFocus and
  Channel.focus
status: Done
assignee: []
created_date: '2026-12-25T16:14:43Z'
updated_date: '2026-12-25T18:17:57Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 283960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Code-reading finding (not yet runtime-confirmed, spotted while investigating TASK-348): (1) Localuser.clearChannelFocus() (src/webpage/localuser.ts:968) clears channelfocus without incrementing Channel.genid, so an in-flight Channel.openMessages()/tryfocusinfinate() can keep mutating #scrollWrap after navigating to a non-channel view such as Discovery or Friends/noChannel; (2) Channel.tryfocusinfinate() (src/webpage/channel.ts:4405) calls await this.focus(id, flash), and Channel.focus() (src/webpage/channel.ts:1947) re-calls this.getHTML(true) whenever this.localuser.channelfocus !== this, so navigating away during that await can reopen the old channel. Write a red-first test reproducing both paths before fixing.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in PR #497 (ebe4a34a): Localuser.clearChannelFocus() advances Channel.genid, Discovery.makeMenu() delegates to clearChannelFocus(), Channel.focus() accepts {openIfClosed, genid} with in-channel callers passing openIfClosed: false, and openMessages()/tryfocusinfinate() guard DOM/skeleton mutations against stale genid/channelfocus.
<!-- SECTION:NOTES:END -->
