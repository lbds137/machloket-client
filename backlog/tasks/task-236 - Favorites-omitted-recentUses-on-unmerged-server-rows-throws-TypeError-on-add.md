---
id: TASK-236
title: 'Favorites: omitted recentUses on unmerged server rows throws TypeError on add*'
status: Done
assignee: []
created_date: '2026-12-13T20:21:00Z'
updated_date: '2026-12-14T00:20:00Z'
labels:
  - bug
  - favorites
dependencies: []
priority: low
ordinal: 167920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #301 review (findings 3 & 4, pre-existing, code-confirmed in src/webpage/favorites.ts:716,929-987): mixNewOldNetwork skips sanitizing unmerged server rows when netEmj.recentUses === undefined (proto-JSON omission). That object stays in local state with recentUses: undefined, so later addEmoji/addStickerFreq/addReactEmoji/addChannelGuild calls hit obj.recentUses.unshift(...) and throw TypeError. Fix: normalize omitted recentUses to [] for unmerged server rows (quietly, no warning) and/or make the add* helpers tolerate missing recentUses; add a unit test covering a server-only row with recentUses omitted.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Landed in PR #307 (d63ef872, 2026-12-13); also folded PR #301 carried lows #1 and #2.
<!-- SECTION:NOTES:END -->
