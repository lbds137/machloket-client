---
id: TASK-256
title: >-
  Composer MDFindChannel and MDFineMentionGen pass full worst-first list to
  MDSearchOptions
status: Done
assignee: []
created_date: '2026-12-20T14:00:00Z'
updated_date: '2026-12-20T14:59:00Z'
labels:
  - composer
dependencies: []
priority: low
ordinal: 187920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-255 (PR #345) review. Localuser.MDFindChannel (src/webpage/localuser.ts:6826-6834) and Localuser.MDFineMentionGen (src/webpage/localuser.ts:6877-6879) sort candidates worst-first and pass the full array to MDSearchOptions, which stops after the first 8 entries and prepends each row. With more than 8 matching channels or members/roles, the popup shows the 8 worst matches and drops the best ones. Slice the tail (.slice(-8), plus verify tie-break order and emoji.ts:744 sibling) and add >8 candidate unit pins.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in PR #347 (6abb3cd9), including the same-pattern sibling in Localuser.findEmoji (asking Emoji.searchEmoji for 8 instead of 10), with 3 >8-candidate unit pins in src/webpage/guildCommands.test.ts.
<!-- SECTION:NOTES:END -->
