---
id: TASK-47
title: Reaction pill adds undefined to favorites
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T16:23:00Z'
labels:
  - deferred
dependencies: []
priority: low
ordinal: 680
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Clicking an existing unicode reaction pill adds undefined to reaction favorites: message.ts ~1901 builds an Emoji without .emoji, then addReactEmoji(emoji.id || emoji.emoji) ~:512. The quick-react recents path can pass a custom emoji's bare id as a string, which never matches a reaction and PUTs /reactions/<id>. Upstream. Trigger: next reaction-UI touch.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #326 (84a69379). Message.reactionToggle now derives target and favKey = target.id || target.name once (fixing unicode reaction pills saving undefined to favorites), and bindButtonEvent quick-react recents now pass the resolved custom Emoji (name:id) instead of bare id string. Pinned red-first in src/webpage/fetchRefusals.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
