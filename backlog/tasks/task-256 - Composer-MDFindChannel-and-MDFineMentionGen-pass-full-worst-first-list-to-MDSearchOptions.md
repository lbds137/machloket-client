---
id: TASK-256
title: >-
  Composer MDFindChannel and MDFineMentionGen pass full worst-first list to
  MDSearchOptions
status: To Do
assignee: []
created_date: '2026-12-20T14:00:00Z'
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
